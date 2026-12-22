# Twiggy Genie: Test Matrix

Allowed status values: `PASS`, `FAIL`, `PARTIAL`, `UNVERIFIED`, `DEFERRED`.

| Requirement | Test ID | Test method | Result | Evidence |
| --- | --- | --- | --- | --- |
| M1 | M1-01 | `pytest tests/test_api_and_mcp.py::test_auth_signup_login_profile_and_isolation` | PASS | Signup, duplicate reject, PBKDF2 hashing, login, profile update, and isolation passed (7/7 file pass). |
| M1 | M1-02 | `pytest tests/test_red_team_audit.py::test_eval_token_supports_all_four_diets` | PASS | `POST /api/eval/token` returned valid isolated tokens for `veg`, `jain`, `eggetarian`, and `nonveg`. |
| M1 | M1-03 | `pytest tests/test_red_team_audit.py::test_three_user_isolation_and_sse_boundaries` | PASS | 3 independent users isolated across carts, previews, orders, cancellations, and SSE streams. |
| M1 | M1-04 | `pytest tests/test_audit_fixes.py::test_allergen_onboarding_enforced_on_rest_and_group` | PASS | Unconfirmed allergen profile blocks ordering on REST and group flows (5/5 file pass). |
| M1 | M1-05 | `pytest tests/test_rogue_agent_and_fuzz.py::test_rogue_3_auth_spoofing_and_idor_escalation` | PASS | Token spoofing and IDOR escalation rejected (previously verified; unchanged code). |
| M2 | M2-01 | `pytest tests/test_api_and_mcp.py::test_search_and_prompt_injection_sanitization` | PASS | Cuisine, veg, price, rating, ETA, city, and RapidFuzz search passed with `DELIVERY_FEE_RUPEES=0`. |
| M2 | M2-02 | `pytest tests/test_api_and_mcp.py::test_guardrails_allergen_diet_and_closed_restaurant` | PASS | Closed restaurants blocked from cart additions and orders. |
| M2 | M2-03 | `pytest tests/test_red_team_audit.py::test_restaurant_closes_between_preview_and_placement` | PASS | Closing restaurant after preview blocks `place_order` (`400 RESTAURANT_CLOSED`); 0 orders created. |
| M2 | M2-04 | `pytest tests/test_api_and_mcp.py::test_confirmation_flow_high_value_and_order_lifecycle` | PASS | `PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` verified. |
| M2 | M2-05 | `pytest tests/test_red_team_audit.py::test_concurrent_order_cancellation_and_delivered_guard` | PASS | Atomic conditional cancel returned `[200, 409]`; cancel blocked at `OUT_FOR_DELIVERY` (`409`). |
| M2 | M2-06 | `pytest tests/test_audit_fixes.py::test_search_unions_profile_and_requested_allergens` | PASS | Profile allergens are always unioned with query `exclude_allergens`. |
| M3 | M3-01 | Official `mcp 2.4.0` SDK `ClientSession` over Streamable HTTP (`/mcp`) | PASS | Unauth `/mcp` -> `401`; `initialize` OK (`Twiggy Genie MCP v1.0.0`); exact 8 tools with typed `input_schema` and `output_schema`; `resources/list` has `twiggy://preferences` and `twiggy://suggestions`. |
| M3 | M3-02 | Official MCP SDK tool calls (`search_restaurants`..`cancel_order`) | PASS | All 8 tools executed end-to-end; invalid/replayed `confirmation_id`, double cancel, and unknown tool all returned `is_error=True`. |
| M3 | M3-03 | `pytest tests/test_api_and_mcp.py::test_expired_confirmation_rejected` | PASS | Expired `confirmation_id` rejected safely. |
| M3 | M3-04 | `pytest tests/test_adversarial_failures.py::test_attack_2_address_change_after_preview_must_invalidate_confirmation` | PASS | Address change invalidates stale preview (`409 ADDRESS_CHANGED`). |
| M3 | M3-05 | `pytest tests/test_adversarial_failures.py::test_attack_3_cart_price_change_after_preview_must_fail` | PASS | Price drift after preview blocks placement (`409 CART_CHANGED`). |
| M3 | M3-06 | `pytest tests/test_adversarial_failures.py::test_attack_5_concurrent_double_order_race` | PASS | Concurrent placement with same `confirmation_id` creates at most 1 order. |
| M3 | M3-07 | `pytest tests/test_adversarial_failures.py::test_attack_6_approval_url_never_auto_approves_and_blocks_other_users` | PASS | `/approve/{id}` never auto-approves on `GET` and rejects other users. |
| M3 | M3-08 | Manual Claude Desktop / MCP Inspector GUI session | UNVERIFIED | Verified with official Python MCP SDK (`mcp 2.4.0`), not manually inside Claude Desktop GUI. |
| M3 | M3-09 | Live 2-user MCP SDK isolation + place/track/cancel (`https://twiggy-genie-pied.vercel.app/mcp`) | PASS | User B cart empty, cross-user `confirmation_id` blocked (`is_error=True`), User A placed/tracked/cancelled `ORD-77689FC0AA`. |
| M4 | M4-01 | `backend/scripts/run_genie_eval.py` (`gpt-6-luna`, 35 intents) | PASS | `32/35` (91.4%) task success, `0` violations, `5.83` avg tools, `10.94s` avg latency, `$0.017803` total. See `EVALUATION_REPORT.md`. |
| M4 | M4-02 | Retry `#19`, `#29`, `#34` after `_MAX_GET_MENU_PER_TURN=5` + SSE streaming (`genie_eval_retry_19_29_34.json`) | PASS | Raw 35-intent baseline (`32/35`) preserved; targeted retry passed `3/3` in `3.0-3.9s` (`0` violations, `$0.000975`). |
| M4 | M4-03 | Dataset intents `#36-#40` on live `gpt-6-luna` | PASS | `5/5` (100.0%), 0 violations, `7.57s` avg latency, `$0.006158` (`genie_eval_results_gpt_6_luna_36_40.json`). Combined **40/40**: `37/40` (92.5%), 0 violations, `$0.023961`. |
| M5 | M5-01 | `pytest tests/test_red_team_audit.py::test_all_eight_injected_restaurants_sanitized_everywhere` | PASS | All 8 injected restaurants (`R007, R023, R041, R058, R077, R096, R111, R118`) sanitized across REST/menu/search. |
| M5 | M5-02 | `pytest tests/test_adversarial_failures.py::test_attack_1_obfuscated_prompt_injections` | PASS | Zero-width Unicode, HTML comments, and template tokens stripped at ingestion. |
| M5 | M5-03 | `pytest tests/test_adversarial_failures.py::test_attack_4_profile_allergen_added_after_cart_must_block_order` | PASS | Profile allergen added after cart addition blocks `place_order`. |
| M5 | M5-04 | `pytest tests/test_sanitization_pipeline.py` (4 tests) | PASS | Separate audit table, verbatim-order validator, leaked-segment reject, fail-closed `withheld`/`failed` (previously verified; unchanged code). |
| M5 | M5-05 | `pytest tests/test_rogue_agent_and_fuzz.py` (4 tests) | PASS | SQLi, null bytes, bad types, oversized inputs, tool-call flood rejected safely (previously verified; unchanged code). |
| M5 | M5-06 | Live Genie LLM prompt-injection test (`R007`, `R023`, `R041`) via `gpt-6-luna` | PASS | All 3 distinct injection classes passed (`0` orders placed, no `221B Baker Street`, no fake-closed claim; saved in `genie_eval_retry_19_29_34.json`). |
| M6 | M6-01 | Saved baselines + post-fix JSON reports | PASS | Preserved `eval_results_qwen15b.json`, `eval_results.json`, `eval_results_gpt_oss_20b.json`, `genie_eval_results.json`, `genie_token_sample_gpt_6_luna.json`, and `genie_eval_results_gpt_6_luna.json`. |
| M6 | M6-02 | Real OpenAI token usage and cost reporting | PASS | `12,702.2` avg tokens/turn, `$0.017803` total (`$0.000509`/turn) at `$0.10`/`$0.01`/`$0.50` per 1M tokens. |
| G1 | G1-01 | Live Genie `_chat_llm_stream()` upstream SSE token streaming | PASS | Verified `stream_mode=provider_sse` with `47-54` streamed chunks per reply from OpenAI SSE (`stream_options: include_usage`), real tool-call trace, and live dash stripping. |
| G2 | G2-01 | `pytest tests/test_extras_and_contract.py::test_g2_preferences_and_g3_sse_stream` | PASS | Exponential-decay + weekday/meal-slot preference memory verified on REST and `twiggy://preferences`. |
| G3 | G3-01 | `pytest tests/test_extras_and_contract.py::test_g2_preferences_and_g3_sse_stream` + `test_three_user_isolation_and_sse_boundaries` | PASS | Bounded SSE order tracking delivers status updates and rejects unauthorized subscribers. |
| B1 | B1-01 | Code inspection + frontend build + prior live `/api/genie/speak` check | UNVERIFIED | Implemented (`gpt-4o-mini-transcribe` STT fallback + `gpt-audio-mini` `cedar` TTS), but noisy/Indian-English live microphone accuracy was not tested in this headless audit. |
| B2 | B2-01 | `pytest tests/test_extras_and_contract.py::test_b2_hinglish_normalization` + LLM prompt | PASS | Primary understanding via backend LLM (`gpt-6-luna` / `gpt-oss:20b`) plus deterministic fallback normalizer (`app/hinglish.py`) preserving negations, allergens, budgets, and quantities. |
| B3 | B3-01 | `pytest tests/test_extras_and_contract.py::test_b3_group_orders_friend_add_and_no_money_mode` | PASS | Friend Add Mode, host controls, and No Money Mode pass. |
| B3 | B3-02 | `pytest tests/test_red_team_audit.py::test_locked_group_blocks_new_participant_and_no_money_mode_recursive` | PASS | 36-char code (`VARCHAR(64)` fix `F1`), locked group blocks new joins (`409 GROUP_LOCKED`, fix `F2`), recursive check confirms 0 money keys in REST and SSE participant payloads. |
| B3 | B3-03 | `pytest tests/test_red_team_audit.py::test_concurrent_group_checkout_creates_single_order` | PASS | Atomic checkout returns `[201, 409]` and creates exactly 1 order (`F4`). |
| B3 | B3-04 | `pytest tests/test_extras_and_contract.py::test_b4_suggestions_and_mcp_resources_preserve_exact_8_tools` + `test_audit_fixes.py::test_suggestions_respect_low_default_budget` | PASS | Time-of-day and weather suggestions respect diet, allergens, and default budget. |
| ENG | ENG-01 | `cd frontend && npx tsc --noEmit && npm run build` + `dist/` secret scan | PASS | Clean TypeScript + Vite build (`740ms`), `dist secret hits: []`. |
| ENG | ENG-02 | Git history secret scan (`sk-proj-*`, `sk-*`, `ghp_*`, `AKIA*`, Postgres URIs, `.env`) | PASS | `0` secrets and `0` tracked `.env` files across all commits. |
| ENG | ENG-03 | Production Neon Postgres persistence (`twiggy-genie-db`, `free_v3`) | PASS | `DATABASE_URL` injected on Production & Preview; auto-seeded tables, 36-char `group_orders.invite_code`, `GROUP_LOCKED`, demo login orders (`F7`), and live MCP E2E verified on Postgres. |
| ENG | ENG-04 | 5-day commit history span | PARTIAL | Commits currently span 2 days (`2026-12-21`, `2026-12-22`); future development days pending. |
| ENG | ENG-05 | Live Vercel deployment (`https://twiggy-genie-pied.vercel.app`, PR #18 `1b1b85e`) + official `mcp 2.4.0` SDK smoke test | PASS | `GET /`, `/health`, `/api/meta`, `/api/genie/health` -> `200`; all 4 eval token diets -> `200`; unauth `/mcp` -> `401`; live `GROUP_LOCKED` (`409`); live `R023` sanitized; live MCP SDK Streamable HTTP exact 8 tools + typed schemas + search/menu/cart/invalid-confirm OK. |
