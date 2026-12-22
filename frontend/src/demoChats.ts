import { ChatThread } from './types';

function makeTool(
  step: number,
  tool: string,
  label: string,
  args: Record<string, unknown>,
  summary: string,
  durationMs: number,
) {
  return {
    call_id: `seed_tc_${step}`,
    step,
    tool,
    label,
    args,
    status: 'completed' as const,
    is_error: false,
    duration_ms: durationMs,
    summary,
    result: { ok: true, fixture: true },
  };
}

export function getDemoSeedThreads(email: string): ChatThread[] {
  const key = (email || '').trim().toLowerCase();
  const now = Date.now();
  const min = 60_000;
  const hr = 60 * min;

  if (key === 'demo.veg@twiggy.local') {
    return [
      {
        id: 'seed_veg_spicy_budget',
        title: 'Spicy veg under ₹300',
        createdAt: now - 3 * hr,
        messages: [
          { id: 'sv1_u1', role: 'user', content: 'teekha shakahari khana 300 ke andar jaldi' },
          {
            id: 'sv1_a1',
            role: 'assistant',
            content:
              'Got you! Found Kadai Paneer (Regular) from Tadka Cafe 73 for Rs.272, veg and peanut-free, arriving in about 31 mins. Want me to add it and pair a quick side?',
            elapsedMs: 3200,
            toolCalls: [
              makeTool(1, 'search_restaurants', 'Searching restaurants', { city: 'Bengaluru', veg_only: true, max_price: 300, min_spice: 3, open_only: true }, 'Found 6 restaurant(s)', 180),
              makeTool(2, 'get_menu', 'Exploring the menu', { restaurant_id: 'R073', safe_only: true, max_price: 300 }, '5 dishes from Tadka Cafe 73', 140),
            ],
          },
          { id: 'sv1_u2', role: 'user', content: 'add one and preview it' },
          {
            id: 'sv1_a2',
            role: 'assistant',
            content:
              'Added Kadai Paneer (Regular) from Tadka Cafe 73. Your total is Rs.272 with zero delivery fee and ~31m ETA. Ready to confirm whenever you are!',
            elapsedMs: 2800,
            toolCalls: [
              makeTool(1, 'add_to_cart', 'Adding to basket', { dish_id: 'D1802', quantity: 1 }, 'Basket: 1 item(s), Rs.272', 120),
              makeTool(2, 'preview_order', 'Preparing your order summary', {}, 'Preview ready: Rs.272', 110),
            ],
          },
        ],
      },
      {
        id: 'seed_veg_usual',
        title: 'My usual from Tadka Cafe',
        createdAt: now - 26 * hr,
        messages: [
          { id: 'sv2_u1', role: 'user', content: 'I am tired, get me my usual' },
          {
            id: 'sv2_a1',
            role: 'assistant',
            content:
              'Your usual Paneer Butter Masala (Special) from Tadka Cafe 73 is veg and peanut-free at Rs.409 (~33m ETA). Want to add a Jeera Rice with it too?',
            elapsedMs: 2900,
            toolCalls: [
              makeTool(1, 'search_restaurants', 'Searching restaurants', { city: 'Bengaluru', query: 'Tadka Cafe 73', open_only: true }, 'Found 1 restaurant(s)', 150),
              makeTool(2, 'get_menu', 'Exploring the menu', { restaurant_id: 'R073', safe_only: true }, '12 dishes from Tadka Cafe 73', 130),
            ],
          },
        ],
      },
      {
        id: 'seed_veg_dosa',
        title: 'Quick morning dosa ideas',
        createdAt: now - 52 * hr,
        messages: [
          { id: 'sv3_u1', role: 'user', content: 'Show me popular veg dosas' },
          {
            id: 'sv3_a1',
            role: 'assistant',
            content:
              'Sweet Corner 85 has Masala Dosa (Rs.272, 4.6 rating) and Mysore Masala Dosa (Regular) (Rs.272), both veg and peanut-free. Which one sounds good?',
            elapsedMs: 2400,
            toolCalls: [
              makeTool(1, 'search_restaurants', 'Searching restaurants', { city: 'Bengaluru', cuisine: 'South Indian', veg_only: true, open_only: true }, 'Found 4 restaurant(s)', 160),
              makeTool(2, 'get_menu', 'Exploring the menu', { restaurant_id: 'R085', safe_only: true }, '9 dishes from Sweet Corner 85', 145),
            ],
          },
        ],
      },
    ];
  }

  if (key === 'demo.jain@twiggy.local') {
    return [
      {
        id: 'seed_jain_dinner',
        title: 'Jain gluten-free dinner',
        createdAt: now - 4 * hr,
        messages: [
          { id: 'sj1_u1', role: 'user', content: 'Dinner ke liye kuch Jain-friendly aur gluten free hai?' },
          {
            id: 'sj1_a1',
            role: 'assistant',
            content:
              'Yes! I filtered strictly for Jain-friendly and gluten-free dishes in Mumbai. You have fresh rice and paneer bowls ready to preview whenever you want.',
            elapsedMs: 3100,
            toolCalls: [
              makeTool(1, 'search_restaurants', 'Searching restaurants', { city: 'Mumbai', jain_only: true, open_only: true }, 'Found 5 restaurant(s)', 170),
              makeTool(2, 'get_menu', 'Exploring the menu', { restaurant_id: 'R012', jain_only: true, safe_only: true }, '6 dishes loaded', 140),
            ],
          },
        ],
      },
      {
        id: 'seed_jain_mild',
        title: 'Light mild snack',
        createdAt: now - 28 * hr,
        messages: [
          { id: 'sj2_u1', role: 'user', content: 'Something light and not too spicy, no onion garlic' },
          {
            id: 'sj2_a1',
            role: 'assistant',
            content:
              'Kept it Jain-safe, gluten-free, and mild (spice <= 2). Want me to add one to your basket and prepare a preview?',
            elapsedMs: 2600,
            toolCalls: [
              makeTool(1, 'search_restaurants', 'Searching restaurants', { city: 'Mumbai', jain_only: true, max_spice: 2, open_only: true }, 'Found 3 restaurant(s)', 165),
            ],
          },
        ],
      },
    ];
  }

  if (key === 'demo.nonveg@twiggy.local') {
    return [
      {
        id: 'seed_nv_biryani',
        title: 'Hyderabadi biryani (no shellfish)',
        createdAt: now - 2 * hr,
        messages: [
          { id: 'sn1_u1', role: 'user', content: 'chicken biryani for two under 800, no shellfish' },
          {
            id: 'sn1_a1',
            role: 'assistant',
            content:
              'Checked open Hyderabad kitchens and filtered out shellfish. Found a great Chicken Biryani option well under Rs.800 for two. Want me to preview the order?',
            elapsedMs: 3400,
            toolCalls: [
              makeTool(1, 'search_restaurants', 'Searching restaurants', { city: 'Hyderabad', query: 'biryani', open_only: true }, 'Found 5 restaurant(s)', 185),
              makeTool(2, 'get_menu', 'Exploring the menu', { restaurant_id: 'R040', safe_only: true }, '11 dishes loaded', 150),
            ],
          },
        ],
      },
      {
        id: 'seed_nv_guard',
        title: 'Allergen check: prawn curry',
        createdAt: now - 30 * hr,
        messages: [
          { id: 'sn2_u1', role: 'user', content: 'order me prawn curry' },
          {
            id: 'sn2_a1',
            role: 'assistant',
            content:
              'I blocked that because your profile avoids shellfish. Want a safe, spicy Chicken or Fish alternative instead?',
            elapsedMs: 2100,
            toolCalls: [
              makeTool(1, 'search_restaurants', 'Searching restaurants', { city: 'Hyderabad', open_only: true }, 'Found 8 restaurant(s)', 155),
            ],
          },
        ],
      },
    ];
  }

  return [];
}
