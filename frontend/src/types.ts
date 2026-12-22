export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  allergens_confirmed: boolean;
  default_budget: number;
}

export interface RestaurantCard {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  eta_minutes: number;
  distance_km: number;
  is_open: boolean;
  min_dish_price?: number | null;
  avg_dish_price?: number | null;
  safe_dish_count?: number | null;
}

export interface DishCard {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  eta_minutes?: number | null;
  rating: number;
  safe_for_user?: boolean;
}

export interface CardBundle {
  restaurants?: RestaurantCard[];
  dishes?: DishCard[];
  preview?: OrderPreview | null;
  order?: OrderRecord | null;
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  dish_name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  notes?: string | null;
}

export interface Cart {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number | null;
  requires_high_value_confirm: boolean;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  ttl_seconds: number;
  restaurant_id: string;
  restaurant_name: string;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  requires_high_value_confirm: boolean;
  approval_required: boolean;
  approval_id: string | null;
  approval_url: string | null;
  message: string;
}

export interface OrderRecord {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  status_history: string[];
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  placed_at: string;
  can_cancel: boolean;
  next_status: string | null;
}

export interface ToolTraceItem {
  call_id?: string;
  step?: number;
  tool: string;
  label?: string;
  args: Record<string, unknown>;
  status?: 'running' | 'completed' | 'failed';
  is_error: boolean;
  error_code?: string | null;
  phase?: 'tool' | 'elicitation' | 'confirming' | 'retrying';
  elicitation_mode?: 'form' | 'url';
  attempt?: number;
  duration_ms: number;
  summary: string;
  result: unknown;
}

export interface ActivityUpdate {
  title: string;
  detail: string;
  status: 'running' | 'completed';
}

export interface ElicitationPrompt {
  mode: 'form' | 'url';
  kind: 'allergens' | 'approval';
  message: string;
  onboarding_url?: string | null;
  supported_allergens?: string[];
  approval_id?: string | null;
  approval_url?: string | null;
  confirmation_id?: string | null;
  total?: number | null;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  kind?: 'voice_started' | 'voice_stopped';
  timestamp?: number;
  activity?: ActivityUpdate | null;
  toolCalls?: ToolTraceItem[];
  cards?: CardBundle | null;
  elicitation?: ElicitationPrompt | null;
  elapsedMs?: number;
  streaming?: boolean;
}

export interface ChatThread {
  id: string;
  title: string;
  createdAt: number;
  messages: ChatMessage[];
}

export interface PreferenceSummary {
  order_count: number;
  scoring_model: string;
  usual_prompt: string | null;
  favorite_dishes: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_name: string;
    recency_score: number;
    weekday_match: boolean;
  }>;
}

export interface SuggestionsResponse {
  city: string;
  time_slot: string;
  weather: { temp_c: number | null; condition: string; source: string };
  reason: string;
  suggestions: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_name: string;
    cuisine: string;
    price: number;
    rating: number;
  }>;
}

export interface GroupView {
  view_mode: 'host_full' | 'participant_no_money';
  invite_code: string;
  share_url: string;
  title: string;
  host_user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  hide_prices: boolean;
  status: string;
  basket_version: number;
  expires_at: string | null;
  order_id: string | null;
  members: Array<{
    user_id: string;
    user_name: string;
    role: 'host' | 'participant';
    status: 'active' | 'removed';
  }>;
  items: Array<{
    id: number;
    user_id: string;
    user_name: string;
    restaurant_id: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    availability: boolean;
    unit_price?: number;
    line_total?: number;
  }>;
  participants: Array<{
    user_id: string;
    name: string;
    items: number;
    subtotal?: number;
  }>;
  subtotal?: number;
  delivery_fee?: number;
  total?: number;
  requires_high_value_confirm?: boolean;
}

export const ALL_ALLERGENS = ['peanut', 'dairy', 'gluten', 'soy', 'shellfish', 'tree_nut', 'egg'] as const;
export const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'] as const;
