"""Every selector and in-page script in one place, so a site change is a one-file fix.

Google Maps selectors were verified live (Chrome, en, Nov 2026): results feed div[role="feed"] with
div[role="article"] cards, the place link a[href*="/maps/place/"] (aria-label = name), the website link
a[data-value="Website"], the rating span[role="img"] "4.7 stars 1,731 Reviews"; listing buttons
[data-item-id="address"], [data-item-id^="phone:tel:"], a[data-item-id="authority"].

Yelp selectors are best-effort: Yelp served a DataDome captcha to the automated browser during
verification, so they could not be checked live (see README, "Untested").
"""

MAPS_FEED = 'div[role="feed"]'
MAPS_END_TEXT = "You've reached the end of the list"

MAPS_CARDS = """() => {
  const feed = document.querySelector('div[role="feed"]');
  if (!feed) return {cards: [], end: false};
  const cards = [...feed.querySelectorAll('div[role="article"]')].map(a => {
    const place = a.querySelector('a[href*="/maps/place/"]');
    const site = a.querySelector('a[data-value="Website"]');
    return {
      name: place ? (place.getAttribute('aria-label') || '') : (a.getAttribute('aria-label') || ''),
      url: place ? place.href : '',
      website: site ? site.href : '',
      text: a.innerText || '',
      stars: [...a.querySelectorAll('span[role="img"]')].map(x => x.getAttribute('aria-label') || ''),
      sponsored: /(^|\\n)Sponsored(\\n|$)/.test(a.innerText || '') || !!a.querySelector('a[href*="/aclk"]'),
    };
  });
  return {cards, end: (feed.innerText || '').includes("You've reached the end of the list")};
}"""

MAPS_SCROLL = """() => { const f = document.querySelector('div[role="feed"]'); if (f) f.scrollBy(0, f.clientHeight * 0.9); }"""

MAPS_DETAILS = """() => {
  const q = s => document.querySelector(s);
  const phone = q('[data-item-id^="phone:tel:"]');
  const site = q('a[data-item-id="authority"]');
  const addr = q('[data-item-id="address"]');
  const cat = q('button[jsaction*="category"]');
  const h1 = q('h1');
  return {
    name: h1 ? h1.innerText.trim() : '',
    phone: phone ? phone.getAttribute('data-item-id').split('tel:')[1] : '',
    website: site ? site.href : '',
    address: addr ? (addr.getAttribute('aria-label') || addr.innerText || '').trim() : '',
    category: cat ? cat.innerText.trim() : '',
  };
}"""

YELP_CARDS = """() => {
  const out = []; const seen = new Set();
  for (const a of document.querySelectorAll('h3 a[href*="/biz/"], h4 a[href*="/biz/"], a[href*="/biz/"][name]')) {
    const url = a.href.split('?')[0];
    if (seen.has(url) || !a.innerText.trim()) continue;
    seen.add(url);
    let card = a;
    for (let i = 0; i < 10 && card.parentElement; i++) {
      card = card.parentElement;
      if (card.querySelector('[aria-label*="star rating"]') && card.innerText.length > 80) break;
    }
    const text = card.innerText || '';
    out.push({
      name: a.innerText.trim(), url,
      text: text.slice(0, 1500),
      stars: [...card.querySelectorAll('[aria-label*="star rating"]')].map(x => x.getAttribute('aria-label') || ''),
      sponsored: /(^|\\n)(Sponsored|Sponsored Result)(\\n|$)/.test(text) || a.href.includes('adredir'),
    });
  }
  return {cards: out, blocked: !document.querySelector('a[href*="/biz/"]')};
}"""

YELP_DETAILS = """() => {
  const label = txt => {
    const el = [...document.querySelectorAll('p, span')].find(e => e.children.length === 0 && e.innerText.trim() === txt);
    return el ? el.parentElement : null;
  };
  const after = txt => { const box = label(txt); if (!box) return ''; return box.innerText.replace(txt, '').trim().split('\\n')[0]; };
  const siteBox = label('Business website');
  const siteLink = siteBox ? (siteBox.querySelector('a[href*="biz_redir"]') || siteBox.parentElement.querySelector('a[href*="biz_redir"]')) : null;
  let ldAddress = null;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const objs = [].concat(JSON.parse(s.textContent));
      for (const o of objs) if (o && o.address && o.address.streetAddress) { ldAddress = o.address; break; }
    } catch (e) {}
    if (ldAddress) break;
  }
  const addr = document.querySelector('address');
  const h1 = document.querySelector('h1');
  return {
    name: h1 ? h1.innerText.trim() : '',
    phone: after('Phone number'),
    website: siteLink ? siteLink.href : '',
    ld_address: ldAddress,
    address: addr ? addr.innerText.trim() : '',
  };
}"""
