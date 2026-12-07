"""The two shapes a lead goes through: one cleaned sheet row (Record), then one merged business (Lead)."""

from __future__ import annotations

from dataclasses import dataclass, field, fields

from .normalize import Address, Phone, Website


@dataclass
class Record:
    """One sheet row after map -> parse -> normalize."""

    row: int  # 1-based data row in the sheet
    source: str
    name: str
    name_key: str
    address: Address
    phones: list[Phone] = field(default_factory=list)
    emails: list[str] = field(default_factory=list)
    website: Website | None = None
    category: str = ""
    owner_name: str = ""
    rating: float | None = None
    reviews: int | None = None
    source_url: str = ""
    sponsored: bool = False
    email_source: str = ""
    enrich_status: str = ""
    query: str = ""
    industry: str = ""
    search_city: str = ""
    country: str = ""
    notes: list[str] = field(default_factory=list)

    @property
    def own_domain(self) -> str:
        """The business's own website domain; listing/social sites never count."""
        return self.website.domain if self.website and not self.website.is_listing else ""


@dataclass
class Lead:
    """One business after duplicates are merged: what goes to Atlas."""

    name: str
    name_key: str
    category: str = ""
    street: str = ""
    city: str = ""
    state: str = ""
    postal_code: str = ""
    country: str = ""
    phone: str = ""  # E.164
    phone_national: str = ""
    phone_type: str = ""
    phone_source: str = ""
    phone_alt: list[str] = field(default_factory=list)
    email: str = ""
    email_alt: list[str] = field(default_factory=list)
    email_source: str = ""
    website: str = ""
    domain: str = ""
    owner_name: str = ""
    rating: float | None = None
    reviews: int | None = None
    sources: list[str] = field(default_factory=list)
    maps_url: str = ""
    yelp_url: str = ""
    sponsored: bool = False
    merged_from: int = 1
    original_names: list[str] = field(default_factory=list)
    industry: str = ""
    search_city: str = ""
    enrich_status: str = ""
    notes: list[str] = field(default_factory=list)
    # Set later in the pipeline / by the CRM step.
    status: str = "ready"  # ready, already_sent, rejected, dry_run, inserted, failed, exists_in_crm
    reason: str = ""
    crm_id: str = ""

    @classmethod
    def from_row(cls, row: dict, sep: str = "; ") -> "Lead":
        """Rebuild a Lead from as_row() output (e.g. a job's leads.json)."""
        kwargs: dict = {}
        for f in fields(cls):
            if f.name not in row:
                continue
            v = row[f.name]
            if f.name in ("phone_alt", "email_alt", "sources", "original_names", "notes"):
                v = [x for x in v.split(sep) if x] if isinstance(v, str) else list(v or [])
            elif f.name in ("rating", "reviews"):
                v = None if v in ("", None) else (float(v) if f.name == "rating" else int(v))
            elif f.name == "merged_from":
                v = int(v or 1)
            elif f.name == "sponsored":
                v = v in (True, "True", "true", "yes", "1")
            kwargs[f.name] = v
        return cls(**kwargs)

    def as_row(self, sep: str = "; ") -> dict:
        """Flat dict for sheets and JSON (lists joined)."""
        out = {}
        for k, v in self.__dict__.items():
            out[k] = sep.join(str(x) for x in v) if isinstance(v, list) else ("" if v is None else v)
        return out
