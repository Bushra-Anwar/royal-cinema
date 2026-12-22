# Ticket pricing

Pricing plans are stored in the existing ERP records collection as `pricing_plans`. Offers are stored on each plan. No database migration is required.

The calculation applies the following rules in order. A later matching rule replaces the earlier price.

1. Default price
2. Seat category
3. Screen and category, or screen default
4. Weekday or weekend
5. Specific day of week
6. Holiday date
7. Show and category, or show default
8. Movie and category, or movie default

Dates use ISO format. Weekday keys are 0 for Sunday through 6 for Saturday. Prices are rounded to paise. Offer eligibility uses the selected show date and time, scope, quantity, coupon and recorded usage. The highest-priority eligible offer with a discount wins. Equal priorities are ordered by offer ID. Offers are not stacked.

Supported types are `fixed_price`, `percent`, `fixed_amount`, `group_price` and `buy_x_get_y`. A fixed amount applies once to the quoted category group. A group price applies to that group as a whole.

The kiosk requests a quote per seat category. Booking records can retain the calculated quote snapshot. Existing bookings are not recalculated when a plan changes.

Mixed-category group offers, concurrent usage limits, payment reconciliation, and the full POS integration require further end-to-end verification before production use.
