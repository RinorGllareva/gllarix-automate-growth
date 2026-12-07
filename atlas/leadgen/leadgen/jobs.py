"""Job queue: one browser job at a time, a bounded queue, state saved on disk, cancel, restart-safe."""

from __future__ import annotations

import json
import secrets
import threading
import traceback
from collections import deque
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

from .browser import Cancelled
from .config import Settings
from .runner import Hooks, JobSpec, Scraper, browser_scraper, run_job

ACTIVE = ("queued", "running")
LOG_KEEP = 80


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class QueueFull(Exception):
    pass


@dataclass
class Job:
    id: str
    spec: dict
    status: str = "queued"  # queued, running, done, failed, cancelled
    stage: str = "queued"
    detail: str = ""
    created_at: str = field(default_factory=_now)
    started_at: str = ""
    finished_at: str = ""
    error: str = ""
    counts: dict = field(default_factory=dict)
    files: dict = field(default_factory=dict)
    skipped_sources: dict = field(default_factory=dict)
    industry: str = ""
    atlas_list: str = ""
    acked: int = 0
    log: list[str] = field(default_factory=list)

    def public(self) -> dict:
        d = asdict(self)
        d["files"] = sorted(self.files)  # labels only, never local paths
        return d


class JobManager:
    def __init__(self, settings: Settings, jobs_dir: Path, scraper: Scraper = browser_scraper, on_finish: Callable[[Job], None] | None = None, live: bool = False) -> None:
        self.settings, self.dir, self.scraper, self.on_finish, self.live = settings, jobs_dir, scraper, on_finish, live
        self.dir.mkdir(parents=True, exist_ok=True)
        self.jobs: dict[str, Job] = {}
        self.queue: deque[str] = deque()
        self.cancel_flags: set[str] = set()
        self.lock = threading.Lock()
        self.wake = threading.Event()
        self.stopping = False
        self._load()
        self.worker = threading.Thread(target=self._loop, name="leadgen-worker", daemon=True)
        self.worker.start()

    # ------------------------------------------------------------ persistence

    def _path(self, job_id: str) -> Path:
        return self.dir / job_id / "job.json"

    def _save(self, job: Job) -> None:
        p = self._path(job.id)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(asdict(job), indent=1, ensure_ascii=False), encoding="utf-8")
        tmp.replace(p)

    def _load(self) -> None:
        """Jobs from earlier runs. Anything queued or running when the server stopped is marked failed."""
        for p in sorted(self.dir.glob("*/job.json")):
            try:
                job = Job(**json.loads(p.read_text(encoding="utf-8")))
            except Exception:  # noqa: BLE001 - a broken file never stops the server
                continue
            if job.status in ACTIVE:
                job.status, job.stage, job.error, job.finished_at = "failed", "failed", "the server restarted before this job finished", _now()
                self._save(job)
            self.jobs[job.id] = job

    # ------------------------------------------------------------ API

    def submit(self, spec: JobSpec) -> Job:
        with self.lock:
            waiting = sum(1 for j in self.jobs.values() if j.status in ACTIVE)
            if waiting >= self.settings.server.queue_max:
                raise QueueFull(f"{waiting} jobs are already waiting; try again later")
            job = Job(id=datetime.now().strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(3), spec=asdict(spec))
            self.jobs[job.id] = job
            self.queue.append(job.id)
            self._save(job)
        self.wake.set()
        return job

    def get(self, job_id: str) -> Job | None:
        return self.jobs.get(job_id)

    def list(self, limit: int = 20) -> list[Job]:
        return sorted(self.jobs.values(), key=lambda j: j.created_at, reverse=True)[:limit]

    def busy(self) -> bool:
        return any(j.status in ACTIVE for j in self.jobs.values())

    def cancel(self, job_id: str) -> Job | None:
        with self.lock:
            job = self.jobs.get(job_id)
            if not job:
                return None
            if job.status == "queued":
                self.queue.remove(job_id)
                job.status, job.stage, job.finished_at = "cancelled", "cancelled", _now()
                self._save(job)
            elif job.status == "running":
                self.cancel_flags.add(job_id)
                job.detail = "cancelling..."
        return job

    def mark_acked(self, job: Job, n: int) -> None:
        with self.lock:
            job.acked += n
            self._save(job)

    def stop(self) -> None:
        self.stopping = True
        self.cancel_flags.update(j.id for j in self.jobs.values() if j.status == "running")
        self.wake.set()

    def wait_idle(self, timeout: float = 30) -> bool:
        """For tests: wait until nothing is queued or running."""
        import time

        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if not self.busy():
                return True
            time.sleep(0.05)
        return False

    # ------------------------------------------------------------ worker

    def _loop(self) -> None:
        while not self.stopping:
            self.wake.wait(1)
            self.wake.clear()
            while not self.stopping:
                with self.lock:
                    job_id = self.queue.popleft() if self.queue else None
                if not job_id:
                    break
                self._run(self.jobs[job_id])

    def _run(self, job: Job) -> None:
        def log(msg: str) -> None:
            line = f"{datetime.now().strftime('%H:%M:%S')} {msg}"
            job.log = (job.log + [line])[-LOG_KEEP:]
            self._save(job)

        def stage(name: str, detail: str) -> None:
            job.stage, job.detail = name, detail
            self._save(job)

        job.status, job.started_at = "running", _now()
        self._save(job)
        try:
            spec = JobSpec(**job.spec)
            spec.live = self.live
            res = run_job(spec, self.settings, self.dir / job.id, Hooks(log=log, stage=stage, cancelled=lambda: job.id in self.cancel_flags), self.scraper)
            job.status, job.counts, job.files = "done", res.counts, res.files
            job.skipped_sources, job.industry, job.atlas_list = res.skipped_sources, res.industry, res.atlas_list
        except Cancelled:
            job.status, job.stage = "cancelled", "cancelled"
            log("Cancelled.")
        except Exception as e:  # noqa: BLE001 - a failed job never stops the worker
            job.status, job.stage, job.error = "failed", "failed", f"{type(e).__name__}: {e}"[:500]
            log("Failed: " + traceback.format_exc(limit=3).strip().splitlines()[-1][:300])
        finally:
            job.finished_at = _now()
            self.cancel_flags.discard(job.id)
            self._save(job)
        if self.on_finish:
            try:
                self.on_finish(job)
            except Exception:  # noqa: BLE001
                pass
