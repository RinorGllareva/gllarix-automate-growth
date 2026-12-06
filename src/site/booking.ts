/** The live scheduler every "Book a meeting" on the site opens. */
export const BOOKING_URL = "https://calendly.com/rinorgllareva1/30min";

/**
 * Booking links in the design: the landing page's `#book` (its "Let it run" section), the booking screen, and the
 * booking screen's Cal.com placeholder. On the live site they all go straight to the scheduler.
 */
export const bookingHref = (href: string): string | null =>
  href === "#book" || /^(\.?\/)?Book\.dc\.html(#.*)?$/.test(href) || /^https:\/\/cal\.com\/?$/.test(href) ? BOOKING_URL : null;
