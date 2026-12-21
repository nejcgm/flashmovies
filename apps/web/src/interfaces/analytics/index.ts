export enum ClickTypeEnum {
  HERO_CARD = "hero_card",
  MOVIE_CARD = "movie_card",
  UPNEXT_CARD = "upnext_card",
  MENU_LINK = "menu_link",
  NAVIGATION = "navigation",
  WATCH_MOVIE = "watch_movie",
  WATCH_TRAILER = "watch_trailer",
}

export type PlansAuthIntent = "login" | "register";

export type CheckoutSource = "logged_in" | "after_login" | "after_register";

export type ProUpsellReason =
  | "premium_server"
  | "ad_redirect"
  | "watchlist"
  | "trending_today";

/** Where on the page a paywall or Pro CTA sits. */
export type PaywallLocation =
  | "plans_page"
  | "upsell_modal"
  | "watchlist_paywall"
  | "review_card"
  | "pro_banner"
  | "promo_strip"
  | "header_go_pro"
  | "home_promo"
  | "user_menu";

/**
 * Why a paywall was shown. Upsell reasons stay on `ProUpsellReason`.
 * Inline paywalls use their location, or `watchlist` for the watchlist gate.
 */
export type PaywallReason = ProUpsellReason | PaywallLocation;

/** What a plan CTA does. */
export type PlanCtaType = "get_pro" | "sign_in" | "compare_plans" | "view_plans";

export interface FunnelEventContext {
  pathname?: string;
  search?: string;
  /** Vite dev server build. */
  dev?: boolean;
}
