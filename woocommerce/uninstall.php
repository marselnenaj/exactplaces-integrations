<?php
/**
 * Uninstall cleanup for ExactPlaces Checkout Address Autocomplete.
 * Removes plugin options cleanly when deleted via WordPress Admin.
 */

declare(strict_types=1);

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

$options = [
    'tachyon_checkout_endpoint',
    'tachyon_checkout_publishable_key',
    'tachyon_checkout_secret_key',
    'tachyon_checkout_enable_billing',
    'tachyon_checkout_enable_shipping',
    'tachyon_checkout_limit',
    'tachyon_checkout_debounce_ms',
    'tachyon_checkout_lang',
    'tachyon_checkout_validate_mode',
];

foreach ($options as $option) {
    delete_option($option);
}
