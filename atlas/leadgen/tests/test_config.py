from leadgen.config import resolve_industry


def test_industries_resolve_by_key_label_alias_or_free_text(settings):
    assert resolve_industry(settings, "home_services").atlas_list == "trades"
    assert resolve_industry(settings, "Law Firms").key == "law_firms"
    assert resolve_industry(settings, "med-spa").key == "dental_medspa"
    custom = resolve_industry(settings, "roofers")
    assert custom.key == "custom_roofers" and custom.queries == ["roofers"]


def test_defaults_are_safe(settings):
    assert settings.crm.dry_run is True
    assert settings.enrich.allow_private_hosts is False
    assert settings.browser.headless is False
