=== ExactPlaces Checkout Address Autocomplete (Powered by Tachyon) ===
Contributors: marselnenaj
Tags: woocommerce, checkout, address autocomplete, address validation, gdpr
Requires at least: 6.2
Tested up to: 6.7
Requires PHP: 8.0
WC requires at least: 7.0
WC tested up to: 9.6
Stable tag: 1.0.0
License: MIT
License URI: https://opensource.org/licenses/MIT

Fast, zero-cookie, EU-hosted address autocomplete and optional address validation for WooCommerce checkout powered by ExactPlaces (Tachyon MIT).

== Description ==

ExactPlaces Checkout Address Autocomplete adds fast, typo-tolerant address suggestions directly to your WooCommerce billing and shipping checkout fields without Google Places pricing or third-party tracking cookies.

Key features:

* **Zero cookies and zero tracking:** No cookies, no user profiling, and 0 bytes of query or IP logs on the EU-hosted ExactPlaces gateway (IONOS SE, Germany).
* **Checkout-only script loading:** Loads the lightweight (< 4 KB) `autocomplete.js` script strictly on the WooCommerce checkout page (`is_checkout()`), keeping all other storefront pages untouched.
* **Automatic WooCommerce binding (Classic & Block Checkout):** Automatically populates `#billing_address_1`, `#billing_postcode`, `#billing_city`, `#billing_country` (Classic Checkout) as well as `#shipping-address_1` / `#billing-address_1` (WooCommerce 8.3+ Block Checkout with React native value setters), and triggers WooCommerce checkout recalculation for shipping rates and tax.
* **Clean uninstall:** Includes `uninstall.php` to remove all plugin options cleanly when uninstalled.
* **Official house-number coverage (274M+ house numbers):** Built on OpenStreetMap Planet (220 countries, ODbL 1.0) plus directly integrated official open address registers for Austria (AT BEV), Switzerland (CH swisstopo/GWR), Germany (8 Open-Data states), and France (FR BAN).
* **Optional server-side validation:** Verify delivery addresses before order submission via `POST /v1/validate`, with fail-open behavior so transient network outages never block customer orders.
* **HPOS compatible:** Declares compatibility with WooCommerce High-Performance Order Storage.

== Installation ==

1. Download `exactplaces-woocommerce-checkout.zip` from `https://exactplaces.com/downloads/exactplaces-woocommerce-checkout.zip` and install it via **Plugins -> Add New -> Upload Plugin**.
2. Activate the plugin in WordPress.
3. Navigate to **WooCommerce -> Settings -> ExactPlaces Address**.
4. Enter your **API Endpoint URL** (default: `https://eu-api.exactplaces.com`) and your domain-restricted **Publishable API Key** (`pk_live_...`).
5. Ensure your shop's origin (for example `https://shop.example.com`) is listed in your publishable key's Allowed Origins in the ExactPlaces Dashboard (`https://exactplaces.com/dashboard`).
6. Choose whether to enable Billing autocomplete, Shipping autocomplete, and optional `POST /v1/validate` checkout validation, then click **Save changes**.

== Frequently Asked Questions ==

= Does this plugin set any cookies or track shoppers? =

No. The autocomplete script uses `credentials: 'omit'`, sets no cookies, uses no localStorage tracking identifiers, and ExactPlaces stores 0 bytes of query logs or IP addresses.

= Which external service does this plugin connect to? =

When enabled on the WooCommerce checkout page, the shopper's browser loads `{endpoint}/autocomplete.js` and sends address search queries to `{endpoint}/v1/api` (default endpoint: `https://eu-api.exactplaces.com`). If Checkout Address Validation is enabled in settings, the WordPress server sends the entered shipping or billing address to `{endpoint}/v1/validate` during checkout submission. You can point the API Endpoint URL to your own self-hosted Tachyon instance at any time.

= Does it work with Select2 / SelectWoo country dropdowns? =

Yes. After selecting an address suggestion, the plugin sets the country value, dispatches `change` on the country field, and triggers WooCommerce's `update_checkout` event so shipping zones and VAT recalculate automatically.

= What happens if the Tachyon API is temporarily unreachable during validation? =

The checkout validation hook uses a 3-second timeout and fails open on network or 5xx errors, so legitimate customers are never blocked from completing an order.

= Can I store geocoded addresses permanently in WooCommerce orders? =

Yes. Unlike Google Places API terms, OpenStreetMap (ODbL 1.0) and open government registers allow permanent storage of customer delivery addresses in your store database with standard attribution.

== Screenshots ==

1. WooCommerce -> Settings -> Tachyon Address configuration screen.
2. Live checkout address autocomplete dropdown on the WooCommerce billing form.

== Changelog ==

= 1.0.0 =
* Initial release.
* WooCommerce Settings tab for endpoint, publishable key, billing/shipping toggles, debounce, limit, language, and optional `POST /v1/validate` checkout validation.
* Checkout-only script enqueue (`is_checkout()`), SelectWoo country updates, and HPOS compatibility.

== Upgrade Notice ==

= 1.0.0 =
Initial release of Tachyon Checkout Address Autocomplete.
