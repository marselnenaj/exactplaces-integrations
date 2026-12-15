<?php
/**
 * Automated standalone PHP unit test suite for ExactPlaces WooCommerce Checkout plugin.
 * Runs under plain PHP 8.x with deterministic WordPress & WooCommerce stubs.
 */

declare(strict_types=1);

namespace Automattic\WooCommerce\Utilities {
    class FeaturesUtil {
        public static function declare_compatibility(string $feature, string $file, bool $compat): void {
            $GLOBALS['__wp_hpos_compat'][] = [$feature, $file, $compat];
        }
    }
}

namespace {
    define('ABSPATH', __DIR__ . '/');

    // ---- WordPress / WooCommerce Stubs ----
    $GLOBALS['__wp_options'] = [];
    $GLOBALS['__wp_actions'] = [];
    $GLOBALS['__wp_filters'] = [];
    $GLOBALS['__wp_enqueued'] = [];
    $GLOBALS['__wp_inline'] = [];
    $GLOBALS['__wp_admin_errors'] = [];
    $GLOBALS['__wp_hpos_compat'] = [];
    $GLOBALS['__wp_is_checkout'] = true;
    $GLOBALS['__wp_is_order_received'] = false;
    $GLOBALS['__wp_locale'] = 'de_AT';
    $GLOBALS['__wp_http_mock'] = null;
    $GLOBALS['__wp_last_http_req'] = null;

    class WP_Error {
        public array $errors = [];
        public function add(string $code, string $msg): void { $this->errors[$code][] = $msg; }
        public function has_errors(): bool { return count($this->errors) > 0; }
    }
    class WooCommerce {}
    class WC_Admin_Settings {
        public static function add_error(string $msg): void { $GLOBALS['__wp_admin_errors'][] = $msg; }
    }
    function add_action(string $hook, callable $cb, int $prio = 10, int $args = 1): void { $GLOBALS['__wp_actions'][$hook][] = $cb; }
    function add_filter(string $hook, callable $cb, int $prio = 10, int $args = 1): void { $GLOBALS['__wp_filters'][$hook][] = $cb; }
    function plugin_basename(string $file): string { return basename(dirname($file)) . '/' . basename($file); }
    function admin_url(string $path): string { return 'https://shop.example.at/wp-admin/' . ltrim($path, '/'); }
    function home_url(): string { return 'https://shop.example.at'; }
    function wp_parse_url(string $url) { return parse_url($url); }
    function __(string $t, string $d = ''): string { return $t; }
    function esc_html__(string $t, string $d = ''): string { return $t; }
    function esc_html(string $t): string { return htmlspecialchars($t, ENT_QUOTES, 'UTF-8'); }
    function esc_attr(string $t): string { return htmlspecialchars($t, ENT_QUOTES, 'UTF-8'); }
    function esc_url(string $u): string { return $u; }
    function esc_url_raw(string $u, ?array $protocols = null): string {
        $u = trim($u);
        if ($protocols !== null) {
            $scheme = strtolower((string) parse_url($u, PHP_URL_SCHEME));
            if (!in_array($scheme, $protocols, true)) return '';
        }
        return filter_var($u, FILTER_VALIDATE_URL) ? $u : '';
    }
    function sanitize_text_field(string $s): string { return trim(strip_tags($s)); }
    function absint($v): int { return abs((int) $v); }
    function get_option(string $k, $default = false) { return array_key_exists($k, $GLOBALS['__wp_options']) ? $GLOBALS['__wp_options'][$k] : $default; }
    function update_option(string $k, $v): bool { $GLOBALS['__wp_options'][$k] = $v; return true; }
    function delete_option(string $k): bool { unset($GLOBALS['__wp_options'][$k]); return true; }
    function current_user_can(string $cap): bool { return $cap === 'manage_woocommerce'; }
    function woocommerce_admin_fields(array $fields): void {}
    function woocommerce_update_options(array $fields): void {}
    function is_checkout(): bool { return $GLOBALS['__wp_is_checkout']; }
    function is_order_received_page(): bool { return $GLOBALS['__wp_is_order_received']; }
    function get_locale(): string { return $GLOBALS['__wp_locale']; }
    function wp_json_encode($data, int $flags = 0) { return json_encode($data, $flags); }
    function wp_enqueue_script(string $h, string $src, array $deps, string $ver, bool $in_footer): void {
        $GLOBALS['__wp_enqueued'][$h] = ['src' => $src, 'ver' => $ver, 'in_footer' => $in_footer];
    }
    function wp_add_inline_script(string $h, string $js, string $pos): void {
        $GLOBALS['__wp_inline'][$h] = $js;
    }
    function wp_safe_remote_post(string $url, array $args) {
        $GLOBALS['__wp_last_http_req'] = ['url' => $url, 'args' => $args];
        return ($GLOBALS['__wp_http_mock'])($url, $args);
    }
    function is_wp_error($v): bool { return $v instanceof WP_Error; }
    function wp_remote_retrieve_response_code($res): int { return (int) ($res['code'] ?? 0); }
    function wp_remote_retrieve_body($res): string { return (string) ($res['body'] ?? ''); }

    function assert_true(bool $cond, string $msg): void {
        if (!$cond) {
            fwrite(STDERR, "FAIL: {$msg}\n");
            exit(1);
        }
    }

    require_once __DIR__ . '/tachyon-checkout.php';
    $plugin = Tachyon_WC_Checkout::instance();

    // 1. HPOS compatibility declaration
    $plugin->declare_wc_compatibility();
    assert_true(count($GLOBALS['__wp_hpos_compat']) === 1, 'HPOS compatibility should be declared');
    assert_true($GLOBALS['__wp_hpos_compat'][0][0] === 'custom_order_tables', 'HPOS feature key mismatch');
    assert_true($GLOBALS['__wp_hpos_compat'][0][2] === true, 'HPOS must be true');

    // 2. Settings tab branding
    $tabs = $plugin->add_settings_tab([]);
    assert_true(($tabs['tachyon_checkout'] ?? '') === 'ExactPlaces Address', 'Settings tab must be branded ExactPlaces Address');

    // 3. save_settings_tab: HTTPS-only endpoint, sk_ rejection, clamping
    update_option('tachyon_checkout_publishable_key', 'pk_live_valid_old');
    update_option('tachyon_checkout_endpoint', 'http://insecure.example.com');
    update_option('tachyon_checkout_limit', '99');
    update_option('tachyon_checkout_debounce_ms', '5');
    update_option('tachyon_checkout_lang', 'FR_fr');
    update_option('tachyon_checkout_validate_mode', 'invalid_mode');
    $plugin->save_settings_tab();
    assert_true(get_option('tachyon_checkout_endpoint') === 'https://eu-api.exactplaces.com', 'Insecure HTTP endpoint must fall back to HTTPS default');
    assert_true(get_option('tachyon_checkout_limit') === 10, 'Limit must clamp to max 10');
    assert_true(get_option('tachyon_checkout_debounce_ms') === 50, 'Debounce must clamp to min 50');
    assert_true(get_option('tachyon_checkout_lang') === 'fr', 'Lang must normalize to 2-char lowercase');
    assert_true(get_option('tachyon_checkout_validate_mode') === 'no', 'Invalid validate_mode must fall back to no');

    // Reject endpoint URLs containing credentials, query strings, or fragments; allow valid HTTPS with port & path
    foreach ([
        'https://user:pass@geo.example.at',
        'https://user@geo.example.at/v1',
        'https://geo.example.at?token=leak',
        'https://geo.example.at/proxy?foo=bar',
        'https://geo.example.at#fragment',
        'https://geo.example.at/proxy#hash',
        'https://geo.example.at?',
        'https://geo.example.at#',
    ] as $bad_endpoint) {
        update_option('tachyon_checkout_endpoint', $bad_endpoint);
        $plugin->save_settings_tab();
        assert_true(
            get_option('tachyon_checkout_endpoint') === 'https://eu-api.exactplaces.com',
            "Unsafe endpoint '{$bad_endpoint}' must fall back to HTTPS default"
        );
    }

    update_option('tachyon_checkout_endpoint', 'https://geo.example.at:8443/proxy///');
    $plugin->save_settings_tab();
    assert_true(
        get_option('tachyon_checkout_endpoint') === 'https://geo.example.at:8443/proxy',
        'Valid HTTPS endpoint with port and path must be preserved and trimmed'
    );
    update_option('tachyon_checkout_endpoint', 'https://eu-api.exactplaces.com');
    $plugin->save_settings_tab();

    // Reject sk_live_ in publishable key option
    update_option('tachyon_checkout_publishable_key', 'sk_live_leaked_secret');
    $plugin->save_settings_tab();
    assert_true(get_option('tachyon_checkout_publishable_key') === '', 'sk_live_ in publishable key must be cleared');
    assert_true(count($GLOBALS['__wp_admin_errors']) === 1, 'Admin error must be recorded on sk_live_');

    // 4. enqueue_checkout_assets: strict checkout-only, blocks sk_, emits Classic & Block Checkout JS
    update_option('tachyon_checkout_publishable_key', 'pk_live_shop_123');
    $GLOBALS['__wp_is_checkout'] = false;
    $plugin->enqueue_checkout_assets();
    assert_true(empty($GLOBALS['__wp_enqueued']), 'Must not enqueue on non-checkout pages');

    $GLOBALS['__wp_is_checkout'] = true;
    $GLOBALS['__wp_is_order_received'] = true;
    $plugin->enqueue_checkout_assets();
    assert_true(empty($GLOBALS['__wp_enqueued']), 'Must not enqueue on order-received page');

    $GLOBALS['__wp_is_order_received'] = false;
    $plugin->enqueue_checkout_assets();
    assert_true(
        ($GLOBALS['__wp_enqueued']['tachyon-autocomplete']['src'] ?? '') === 'https://eu-api.exactplaces.com/autocomplete.js',
        'Must enqueue eu-api.exactplaces.com/autocomplete.js'
    );
    $inlineJs = $GLOBALS['__wp_inline']['tachyon-autocomplete'] ?? '';
    assert_true(str_contains($inlineJs, '#\' + prefix + \'_address_1') || str_contains($inlineJs, '_address_1'), 'Inline JS must bind Classic Checkout selectors');
    assert_true(str_contains($inlineJs, '-address_1'), 'Inline JS must bind WooCommerce Block Checkout selectors');
    assert_true(str_contains($inlineJs, 'setNativeValue'), 'Inline JS must use React-safe native value setter');

    // 5. validate_checkout_address: exact, not_found, street_only modes, fail-open on 500 & WP_Error
    update_option('tachyon_checkout_validate_mode', 'require_house');
    $data = [
        'billing_address_1' => 'Seitenstettengasse 5/37',
        'billing_postcode'  => '1010',
        'billing_city'      => 'Wien',
        'billing_country'   => 'AT',
    ];

    $GLOBALS['__wp_http_mock'] = fn() => ['code' => 200, 'body' => json_encode(['status' => 'exact'])];
    $err = new WP_Error();
    $plugin->validate_checkout_address($data, $err);
    assert_true(!$err->has_errors(), 'exact status must pass validation');
    $sentPayload = json_decode((string) $GLOBALS['__wp_last_http_req']['args']['body'], true);
    assert_true(($sentPayload['street'] ?? '') === 'Seitenstettengasse', 'EU street split failed');
    assert_true(($sentPayload['housenumber'] ?? '') === '5/37', 'EU housenumber split failed');

    $GLOBALS['__wp_http_mock'] = fn() => ['code' => 200, 'body' => json_encode(['status' => 'not_found'])];
    $err = new WP_Error();
    $plugin->validate_checkout_address($data, $err);
    assert_true(isset($err->errors['tachyon_address_not_found']), 'not_found must add error');

    $GLOBALS['__wp_http_mock'] = fn() => ['code' => 200, 'body' => json_encode(['status' => 'street_only'])];
    $err = new WP_Error();
    $plugin->validate_checkout_address($data, $err);
    assert_true(isset($err->errors['tachyon_housenumber_unverified']), 'street_only under require_house must add error');

    update_option('tachyon_checkout_validate_mode', 'block_not_found');
    $err = new WP_Error();
    $plugin->validate_checkout_address($data, $err);
    assert_true(!$err->has_errors(), 'street_only under block_not_found must pass');

    // Fail-open on transport error and HTTP 500
    $GLOBALS['__wp_http_mock'] = fn() => new WP_Error();
    $err = new WP_Error();
    $plugin->validate_checkout_address($data, $err);
    assert_true(!$err->has_errors(), 'WP_Error must fail open');

    $GLOBALS['__wp_http_mock'] = fn() => ['code' => 500, 'body' => 'Internal error'];
    $err = new WP_Error();
    $plugin->validate_checkout_address($data, $err);
    assert_true(!$err->has_errors(), 'HTTP 500 must fail open');

    // 6. uninstall.php removes all plugin options
    define('WP_UNINSTALL_PLUGIN', true);
    require __DIR__ . '/uninstall.php';
    assert_true(empty($GLOBALS['__wp_options']), 'uninstall.php must remove all tachyon_checkout_* options');

    echo "ALL WOOCOMMERCE PHP PLUGIN TESTS PASSED (6 suites)!\n";
}
