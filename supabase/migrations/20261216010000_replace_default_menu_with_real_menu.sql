-- Replace ALL legacy/default menu_categories and menu_items in Supabase
-- with the 14 real categories and 71 real Juba Dream Park menu items at exact USD prices.
-- Idempotent and safe: preserves user edits if the one-time marker already exists.

DO $$
DECLARE
  v_real_cat_ids uuid[] := ARRAY[
    '00000000-0000-4000-9000-202612160001'::uuid,
    '00000000-0000-4000-9000-202612160002'::uuid,
    '00000000-0000-4000-9000-202612160003'::uuid,
    '00000000-0000-4000-9000-202612160004'::uuid,
    '00000000-0000-4000-9000-202612160005'::uuid,
    '00000000-0000-4000-9000-202612160006'::uuid,
    '00000000-0000-4000-9000-202612160007'::uuid,
    '00000000-0000-4000-9000-202612160008'::uuid,
    '00000000-0000-4000-9000-202612160009'::uuid,
    '00000000-0000-4000-9000-202612160010'::uuid,
    '00000000-0000-4000-9000-202612160011'::uuid,
    '00000000-0000-4000-9000-202612160012'::uuid,
    '00000000-0000-4000-9000-202612160013'::uuid,
    '00000000-0000-4000-9000-202612160014'::uuid
  ];
  v_real_item_ids uuid[] := ARRAY[
    '00000000-0000-4000-9100-202612160001'::uuid,
    '00000000-0000-4000-9100-202612160002'::uuid,
    '00000000-0000-4000-9100-202612160003'::uuid,
    '00000000-0000-4000-9100-202612160004'::uuid,
    '00000000-0000-4000-9100-202612160005'::uuid,
    '00000000-0000-4000-9100-202612160006'::uuid,
    '00000000-0000-4000-9100-202612160007'::uuid,
    '00000000-0000-4000-9100-202612160008'::uuid,
    '00000000-0000-4000-9100-202612160009'::uuid,
    '00000000-0000-4000-9100-202612160010'::uuid,
    '00000000-0000-4000-9100-202612160011'::uuid,
    '00000000-0000-4000-9100-202612160012'::uuid,
    '00000000-0000-4000-9100-202612160013'::uuid,
    '00000000-0000-4000-9100-202612160014'::uuid,
    '00000000-0000-4000-9100-202612160015'::uuid,
    '00000000-0000-4000-9100-202612160016'::uuid,
    '00000000-0000-4000-9100-202612160017'::uuid,
    '00000000-0000-4000-9100-202612160018'::uuid,
    '00000000-0000-4000-9100-202612160019'::uuid,
    '00000000-0000-4000-9100-202612160020'::uuid,
    '00000000-0000-4000-9100-202612160021'::uuid,
    '00000000-0000-4000-9100-202612160022'::uuid,
    '00000000-0000-4000-9100-202612160023'::uuid,
    '00000000-0000-4000-9100-202612160024'::uuid,
    '00000000-0000-4000-9100-202612160025'::uuid,
    '00000000-0000-4000-9100-202612160026'::uuid,
    '00000000-0000-4000-9100-202612160027'::uuid,
    '00000000-0000-4000-9100-202612160028'::uuid,
    '00000000-0000-4000-9100-202612160029'::uuid,
    '00000000-0000-4000-9100-202612160030'::uuid,
    '00000000-0000-4000-9100-202612160031'::uuid,
    '00000000-0000-4000-9100-202612160032'::uuid,
    '00000000-0000-4000-9100-202612160033'::uuid,
    '00000000-0000-4000-9100-202612160034'::uuid,
    '00000000-0000-4000-9100-202612160035'::uuid,
    '00000000-0000-4000-9100-202612160036'::uuid,
    '00000000-0000-4000-9100-202612160037'::uuid,
    '00000000-0000-4000-9100-202612160038'::uuid,
    '00000000-0000-4000-9100-202612160039'::uuid,
    '00000000-0000-4000-9100-202612160040'::uuid,
    '00000000-0000-4000-9100-202612160041'::uuid,
    '00000000-0000-4000-9100-202612160042'::uuid,
    '00000000-0000-4000-9100-202612160043'::uuid,
    '00000000-0000-4000-9100-202612160044'::uuid,
    '00000000-0000-4000-9100-202612160045'::uuid,
    '00000000-0000-4000-9100-202612160046'::uuid,
    '00000000-0000-4000-9100-202612160047'::uuid,
    '00000000-0000-4000-9100-202612160048'::uuid,
    '00000000-0000-4000-9100-202612160049'::uuid,
    '00000000-0000-4000-9100-202612160050'::uuid,
    '00000000-0000-4000-9100-202612160051'::uuid,
    '00000000-0000-4000-9100-202612160052'::uuid,
    '00000000-0000-4000-9100-202612160053'::uuid,
    '00000000-0000-4000-9100-202612160054'::uuid,
    '00000000-0000-4000-9100-202612160055'::uuid,
    '00000000-0000-4000-9100-202612160056'::uuid,
    '00000000-0000-4000-9100-202612160057'::uuid,
    '00000000-0000-4000-9100-202612160058'::uuid,
    '00000000-0000-4000-9100-202612160059'::uuid,
    '00000000-0000-4000-9100-202612160060'::uuid,
    '00000000-0000-4000-9100-202612160061'::uuid,
    '00000000-0000-4000-9100-202612160062'::uuid,
    '00000000-0000-4000-9100-202612160063'::uuid,
    '00000000-0000-4000-9100-202612160064'::uuid,
    '00000000-0000-4000-9100-202612160065'::uuid,
    '00000000-0000-4000-9100-202612160066'::uuid,
    '00000000-0000-4000-9100-202612160067'::uuid,
    '00000000-0000-4000-9100-202612160068'::uuid,
    '00000000-0000-4000-9100-202612160069'::uuid,
    '00000000-0000-4000-9100-202612160070'::uuid,
    '00000000-0000-4000-9100-202612160071'::uuid
  ];
BEGIN
  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.erp_store_state WHERE id = 'real_menu_2026_12_16_v1') THEN
      RETURN;
    END IF;
  END IF;

  IF to_regclass('public.recipe_ingredients') IS NOT NULL AND to_regclass('public.recipes') IS NOT NULL THEN
    DELETE FROM public.recipe_ingredients
    WHERE recipe_id IN (
      SELECT id FROM public.recipes WHERE NOT (menu_item_id = ANY(v_real_item_ids))
    );
  END IF;

  IF to_regclass('public.recipes') IS NOT NULL THEN
    DELETE FROM public.recipes WHERE NOT (menu_item_id = ANY(v_real_item_ids));
  END IF;

  IF to_regclass('public.menu_items') IS NOT NULL THEN
    DELETE FROM public.menu_items WHERE NOT (id = ANY(v_real_item_ids));
  END IF;

  IF to_regclass('public.menu_categories') IS NOT NULL THEN
    DELETE FROM public.menu_categories WHERE NOT (id = ANY(v_real_cat_ids));

    INSERT INTO public.menu_categories (id, name_ar, sort_order)
    VALUES
      ('00000000-0000-4000-9000-202612160001'::uuid, 'Pizzas', 1),
      ('00000000-0000-4000-9000-202612160002'::uuid, 'Extras', 2),
      ('00000000-0000-4000-9000-202612160003'::uuid, 'Sandwiches', 3),
      ('00000000-0000-4000-9000-202612160004'::uuid, 'Burgers', 4),
      ('00000000-0000-4000-9000-202612160005'::uuid, 'Popcorn', 5),
      ('00000000-0000-4000-9000-202612160006'::uuid, 'Fresh Juices', 6),
      ('00000000-0000-4000-9000-202612160007'::uuid, 'Smoothies', 7),
      ('00000000-0000-4000-9000-202612160008'::uuid, 'Fruits', 8),
      ('00000000-0000-4000-9000-202612160009'::uuid, 'Ice-Cream', 9),
      ('00000000-0000-4000-9000-202612160010'::uuid, 'Water', 10),
      ('00000000-0000-4000-9000-202612160011'::uuid, 'Hot Drinks', 11),
      ('00000000-0000-4000-9000-202612160012'::uuid, 'Mocktails', 12),
      ('00000000-0000-4000-9000-202612160013'::uuid, 'Cocktail Juice', 13),
      ('00000000-0000-4000-9000-202612160014'::uuid, 'Soda & Energy Drinks', 14)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF to_regclass('public.menu_items') IS NOT NULL THEN
    INSERT INTO public.menu_items (id, name_ar, price, category_id, image_url, is_available, requires_oven)
    VALUES
      -- 1. Pizzas (6)
      ('00000000-0000-4000-9100-202612160001'::uuid, 'Chicken Pizza', 10, '00000000-0000-4000-9000-202612160001'::uuid, '/assets/menu/chicken-pizza.jpg', true, true),
      ('00000000-0000-4000-9100-202612160002'::uuid, 'Tuna Pizza', 10, '00000000-0000-4000-9000-202612160001'::uuid, '/assets/menu/tuna-pizza.jpg', true, true),
      ('00000000-0000-4000-9100-202612160003'::uuid, 'Beef Pizza', 10, '00000000-0000-4000-9000-202612160001'::uuid, '/assets/menu/beef-pizza.jpg', true, true),
      ('00000000-0000-4000-9100-202612160004'::uuid, 'Magarita Pizza', 7.5, '00000000-0000-4000-9000-202612160001'::uuid, '/assets/menu/margherita-pizza.jpg', true, true),
      ('00000000-0000-4000-9100-202612160005'::uuid, 'Vegetable Pizza', 8, '00000000-0000-4000-9000-202612160001'::uuid, '/assets/menu/vegetable-pizza.jpg', true, true),
      ('00000000-0000-4000-9100-202612160006'::uuid, 'Special Pizza', 12, '00000000-0000-4000-9000-202612160001'::uuid, '/assets/menu/beef-pizza.jpg', true, true),

      -- 2. Extras (9)
      ('00000000-0000-4000-9100-202612160007'::uuid, 'Chips', 4, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/chips.jpg', true, true),
      ('00000000-0000-4000-9100-202612160008'::uuid, 'Sausage', 5, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/sausage.jpg', true, true),
      ('00000000-0000-4000-9100-202612160009'::uuid, 'Sambusa', 4, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/sambusa.jpg', true, true),
      ('00000000-0000-4000-9100-202612160010'::uuid, 'Rollex', 2.5, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/rollex-chapati.jpg', true, true),
      ('00000000-0000-4000-9100-202612160011'::uuid, 'Chappatti', 2, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/rollex-chapati.jpg', true, true),
      ('00000000-0000-4000-9100-202612160012'::uuid, 'Half Chicken', 10, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/half-chicken.jpg', true, true),
      ('00000000-0000-4000-9100-202612160013'::uuid, 'Full Chicken', 20, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/roast-chicken-wings.jpg', true, true),
      ('00000000-0000-4000-9100-202612160014'::uuid, 'Chicken wings', 6, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/chicken-wings.jpg', true, true),
      ('00000000-0000-4000-9100-202612160015'::uuid, 'Chicken Roll pop', 6.5, '00000000-0000-4000-9000-202612160002'::uuid, '/assets/menu/chicken-shawarma.jpg', true, true),

      -- 3. Sandwiches (6)
      ('00000000-0000-4000-9100-202612160016'::uuid, 'Vegetable Sandwich', 7, '00000000-0000-4000-9000-202612160003'::uuid, '/assets/menu/club-sandwich.jpg', true, true),
      ('00000000-0000-4000-9100-202612160017'::uuid, 'Cheese Sandwich', 6.5, '00000000-0000-4000-9000-202612160003'::uuid, '/assets/menu/club-sandwich.jpg', true, true),
      ('00000000-0000-4000-9100-202612160018'::uuid, 'Beef Sandwich', 8.5, '00000000-0000-4000-9000-202612160003'::uuid, '/assets/menu/club-sandwich.jpg', true, true),
      ('00000000-0000-4000-9100-202612160019'::uuid, 'Chicken Sandwich', 8.5, '00000000-0000-4000-9000-202612160003'::uuid, '/assets/menu/chicken-shawarma.jpg', true, true),
      ('00000000-0000-4000-9100-202612160020'::uuid, 'Chicken Shawarma', 7, '00000000-0000-4000-9000-202612160003'::uuid, '/assets/menu/chicken-shawarma.jpg', true, true),
      ('00000000-0000-4000-9100-202612160021'::uuid, 'Dream Park Club Sandwich', 10, '00000000-0000-4000-9000-202612160003'::uuid, '/assets/menu/club-sandwich.jpg', true, true),

      -- 4. Burgers (4)
      ('00000000-0000-4000-9100-202612160022'::uuid, 'Beef Burger', 8.5, '00000000-0000-4000-9000-202612160004'::uuid, '/assets/menu/beef-burger.jpg', true, true),
      ('00000000-0000-4000-9100-202612160023'::uuid, 'Chicken Burger', 8.5, '00000000-0000-4000-9000-202612160004'::uuid, '/assets/menu/chicken-burger.jpg', true, true),
      ('00000000-0000-4000-9100-202612160024'::uuid, 'Club Burger', 12, '00000000-0000-4000-9000-202612160004'::uuid, '/assets/menu/beef-burger.jpg', true, true),
      ('00000000-0000-4000-9100-202612160025'::uuid, 'Cheese Burger', 9, '00000000-0000-4000-9000-202612160004'::uuid, '/assets/menu/beef-burger.jpg', true, true),

      -- 5. Popcorn (2)
      ('00000000-0000-4000-9100-202612160026'::uuid, 'PopCorn', 1, '00000000-0000-4000-9000-202612160005'::uuid, '/assets/menu/popcorn.jpg', true, false),
      ('00000000-0000-4000-9100-202612160027'::uuid, 'Candy-cotton', 1, '00000000-0000-4000-9000-202612160005'::uuid, '/assets/menu/cotton-candy.jpg', true, false),

      -- 6. Fresh Juices (7)
      ('00000000-0000-4000-9100-202612160028'::uuid, 'Watermelon', 5, '00000000-0000-4000-9000-202612160006'::uuid, '/assets/menu/watermelon-juice.jpg', true, false),
      ('00000000-0000-4000-9100-202612160029'::uuid, 'Pineapple', 5, '00000000-0000-4000-9000-202612160006'::uuid, '/assets/menu/pineapple-orange-juice.jpg', true, false),
      ('00000000-0000-4000-9100-202612160030'::uuid, 'Orange', 6, '00000000-0000-4000-9000-202612160006'::uuid, '/assets/menu/pineapple-orange-juice.jpg', true, false),
      ('00000000-0000-4000-9100-202612160031'::uuid, 'Lemon', 4.5, '00000000-0000-4000-9000-202612160006'::uuid, '/assets/menu/lemon-juice.jpg', true, false),
      ('00000000-0000-4000-9100-202612160032'::uuid, 'Passion', 5.5, '00000000-0000-4000-9000-202612160006'::uuid, '/assets/menu/mango-passion-juice.jpg', true, false),
      ('00000000-0000-4000-9100-202612160033'::uuid, 'Mango', 5.5, '00000000-0000-4000-9000-202612160006'::uuid, '/assets/menu/mango-passion-juice.jpg', true, false),
      ('00000000-0000-4000-9100-202612160034'::uuid, 'Avocado', 4.5, '00000000-0000-4000-9000-202612160006'::uuid, '/assets/menu/avocado-smoothie.jpg', true, false),

      -- 7. Smoothies (5)
      ('00000000-0000-4000-9100-202612160035'::uuid, 'Mango Smoothies', 6, '00000000-0000-4000-9000-202612160007'::uuid, '/assets/menu/mango-passion-juice.jpg', true, false),
      ('00000000-0000-4000-9100-202612160036'::uuid, 'Avocado Smoothie', 6, '00000000-0000-4000-9000-202612160007'::uuid, '/assets/menu/avocado-smoothie.jpg', true, false),
      ('00000000-0000-4000-9100-202612160037'::uuid, 'Strawberry Smoothie', 7, '00000000-0000-4000-9000-202612160007'::uuid, '/assets/menu/strawberry-smoothie.jpg', true, false),
      ('00000000-0000-4000-9100-202612160038'::uuid, 'Banana Smoothie', 6, '00000000-0000-4000-9000-202612160007'::uuid, '/assets/menu/banana-smoothie.jpg', true, false),
      ('00000000-0000-4000-9100-202612160039'::uuid, 'Pineapple Smoothie', 6, '00000000-0000-4000-9000-202612160007'::uuid, '/assets/menu/pineapple-orange-juice.jpg', true, false),

      -- 8. Fruits (2)
      ('00000000-0000-4000-9100-202612160040'::uuid, 'Fruit Salad (Bowl)', 5, '00000000-0000-4000-9000-202612160008'::uuid, '/assets/menu/fruit-salad.jpg', true, false),
      ('00000000-0000-4000-9100-202612160041'::uuid, 'Fruit Platter', 10, '00000000-0000-4000-9000-202612160008'::uuid, '/assets/menu/fruit-salad.jpg', true, false),

      -- 9. Ice-Cream (4)
      ('00000000-0000-4000-9100-202612160042'::uuid, 'Vanilla Ice Cream', 3, '00000000-0000-4000-9000-202612160009'::uuid, '/assets/menu/vanilla-icecream.jpg', true, false),
      ('00000000-0000-4000-9100-202612160043'::uuid, 'Strawberry Ice Cream', 3, '00000000-0000-4000-9000-202612160009'::uuid, '/assets/menu/icecream-berry-mix.jpg', true, false),
      ('00000000-0000-4000-9100-202612160044'::uuid, 'Mixed Ice Cream', 3, '00000000-0000-4000-9000-202612160009'::uuid, '/assets/menu/icecream-berry-mix.jpg', true, false),
      ('00000000-0000-4000-9100-202612160045'::uuid, 'Chocolate Ice Cream', 3, '00000000-0000-4000-9000-202612160009'::uuid, '/assets/menu/chocolate-icecream.jpg', true, false),

      -- 10. Water (2)
      ('00000000-0000-4000-9100-202612160046'::uuid, 'Water', 0.75, '00000000-0000-4000-9000-202612160010'::uuid, '/assets/menu/still-water.jpg', true, false),
      ('00000000-0000-4000-9100-202612160047'::uuid, 'Sparkling Water', 1.5, '00000000-0000-4000-9000-202612160010'::uuid, '/assets/menu/sparkling-water.jpg', true, false),

      -- 11. Hot Drinks (15)
      ('00000000-0000-4000-9100-202612160048'::uuid, 'Black/Green Tea', 2, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/dawa-hot-tea.jpg', true, false),
      ('00000000-0000-4000-9100-202612160049'::uuid, 'Ginger/Lemon Tea', 3, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/dawa-hot-tea.jpg', true, false),
      ('00000000-0000-4000-9100-202612160050'::uuid, 'Dawa Tea', 3.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/dawa-hot-tea.jpg', true, false),
      ('00000000-0000-4000-9100-202612160051'::uuid, 'Special Tea', 3.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/dawa-hot-tea.jpg', true, false),
      ('00000000-0000-4000-9100-202612160052'::uuid, 'Espresso', 2.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/espresso.jpg', true, false),
      ('00000000-0000-4000-9100-202612160053'::uuid, 'Double-Espresso', 3, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/espresso.jpg', true, false),
      ('00000000-0000-4000-9100-202612160054'::uuid, 'Mathiato', 3, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/latte-macchiato.jpg', true, false),
      ('00000000-0000-4000-9100-202612160055'::uuid, 'Cappuccino', 4.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/cappuccino.jpg', true, false),
      ('00000000-0000-4000-9100-202612160056'::uuid, 'Late-Coffee', 4.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/latte-macchiato.jpg', true, false),
      ('00000000-0000-4000-9100-202612160057'::uuid, 'African Tea', 3, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/dawa-hot-tea.jpg', true, false),
      ('00000000-0000-4000-9100-202612160058'::uuid, 'Hot Milk', 3.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/latte-macchiato.jpg', true, false),
      ('00000000-0000-4000-9100-202612160059'::uuid, 'Hot Chocolate', 3.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/hot-chocolate.jpg', true, false),
      ('00000000-0000-4000-9100-202612160060'::uuid, 'Americano', 3.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/espresso.jpg', true, false),
      ('00000000-0000-4000-9100-202612160061'::uuid, 'Moca-Late', 3.5, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/hot-chocolate.jpg', true, false),
      ('00000000-0000-4000-9100-202612160062'::uuid, 'Black Coffee', 2, '00000000-0000-4000-9000-202612160011'::uuid, '/assets/menu/espresso.jpg', true, false),

      -- 12. Mocktails (6)
      ('00000000-0000-4000-9100-202612160063'::uuid, 'Virgin- Mojito', 7, '00000000-0000-4000-9000-202612160012'::uuid, '/assets/menu/virgin-mojito.jpg', true, false),
      ('00000000-0000-4000-9100-202612160064'::uuid, 'Pina Colada', 7, '00000000-0000-4000-9000-202612160012'::uuid, '/assets/menu/pina-colada.jpg', true, false),
      ('00000000-0000-4000-9100-202612160065'::uuid, 'Orange-Syprite', 7, '00000000-0000-4000-9000-202612160012'::uuid, '/assets/menu/orange-spritz.jpg', true, false),
      ('00000000-0000-4000-9100-202612160066'::uuid, 'Watermelon-Syprite', 7, '00000000-0000-4000-9000-202612160012'::uuid, '/assets/menu/watermelon-spritz.jpg', true, false),
      ('00000000-0000-4000-9100-202612160067'::uuid, 'Apple Cooler', 9, '00000000-0000-4000-9000-202612160012'::uuid, '/assets/menu/apple-cooler.jpg', true, false),
      ('00000000-0000-4000-9100-202612160068'::uuid, 'Strawberry', 9, '00000000-0000-4000-9000-202612160012'::uuid, '/assets/menu/strawberry-mocktail.jpg', true, false),

      -- 13. Cocktail Juice (1)
      ('00000000-0000-4000-9100-202612160069'::uuid, 'Cocktail Juice', 6, '00000000-0000-4000-9000-202612160013'::uuid, '/assets/menu/cocktail-juice.jpg', true, false),

      -- 14. Soda & Energy Drinks (2)
      ('00000000-0000-4000-9100-202612160070'::uuid, 'Sodas', 1.5, '00000000-0000-4000-9000-202612160014'::uuid, '/assets/menu/soda.jpg', true, false),
      ('00000000-0000-4000-9100-202612160071'::uuid, 'Red Bull Energy Drink', 2.5, '00000000-0000-4000-9000-202612160014'::uuid, '/assets/menu/red-bull.jpg', true, false)
    ON CONFLICT (id) DO NOTHING;
  END IF;

  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    INSERT INTO public.erp_store_state (id, state, updated_at)
    VALUES (
      'real_menu_2026_12_16_v1',
      jsonb_build_object('migrated', true, 'categories_count', 14, 'items_count', 71),
      now()
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
