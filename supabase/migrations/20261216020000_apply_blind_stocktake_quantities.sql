-- Apply counted blind stocktake quantities (scan0017..scan0020) to public.inventory
-- and default warehouse in public.warehouse_inventory.
-- Idempotent and safe: guarded by marker 'real_inventory_stocktake_qty_2026_12_16' in public.erp_store_state.
-- Does NOT modify menu_items.

DO $$
DECLARE
  v_default_wh_id text;
BEGIN
  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.erp_store_state WHERE id = 'real_inventory_stocktake_qty_2026_12_16') THEN
      RETURN;
    END IF;
  END IF;

  IF to_regclass('public.inventory') IS NOT NULL THEN
    INSERT INTO public.inventory (id, name_ar, unit, quantity, min_level, cost)
    VALUES
      -- FRUITS & VEGETABLES (20)
      ('00000000-0000-4000-8000-202608240001'::uuid, 'Potato', 'kg', 8.58, 0, 0),
      ('00000000-0000-4000-8000-202608240002'::uuid, 'tomato', 'kg', 2.26, 0, 0),
      ('00000000-0000-4000-8000-202608240003'::uuid, 'Mango', 'pcs', 3.5, 0, 0),
      ('00000000-0000-4000-8000-202608240004'::uuid, 'Avocado', 'pcs', 5.5, 0, 0),
      ('00000000-0000-4000-8000-202608240005'::uuid, 'Oranges', 'pcs', 5, 0, 0),
      ('00000000-0000-4000-8000-202608240006'::uuid, 'Watermelon', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240007'::uuid, 'Lemon', 'kg', 0.5, 0, 0),
      ('00000000-0000-4000-8000-202608240008'::uuid, 'Apple', 'pcs', 2, 0, 0),
      ('00000000-0000-4000-8000-202608240009'::uuid, 'Black tea', 'pcs', 126, 0, 0),
      ('00000000-0000-4000-8000-202608240010'::uuid, 'Honey', 'bottle', 5, 0, 0),
      ('00000000-0000-4000-8000-202608240011'::uuid, 'Green tea', 'pcs', 32, 0, 0),
      ('00000000-0000-4000-8000-202608240012'::uuid, 'Fresh milk', 'L', 14.5, 0, 0),
      ('00000000-0000-4000-8000-202608240013'::uuid, 'Milk powder', 'bottle', 1, 0, 0),
      ('00000000-0000-4000-8000-202608240014'::uuid, 'pineapple', 'pcs', 3, 0, 0),
      ('00000000-0000-4000-8000-202608240015'::uuid, 'Soda', 'pcs', 428, 0, 0),
      ('00000000-0000-4000-8000-202608240016'::uuid, 'Nice water', 'pcs', 14, 0, 0),
      ('00000000-0000-4000-8000-202608240017'::uuid, 'Red bull', 'pcs', 24, 0, 0),
      ('00000000-0000-4000-8000-202608240018'::uuid, 'Water', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240019'::uuid, 'PASSION', 'kg', 0.5, 0, 0),
      ('00000000-0000-4000-8000-202608240020'::uuid, 'BAVARIAI', 'pcs', 19, 0, 0),
      -- KITCHEN ITEMS (27)
      ('00000000-0000-4000-8000-202608240021'::uuid, 'Azam', 'kg', 8, 0, 0),
      ('00000000-0000-4000-8000-202608240022'::uuid, 'Minced meat', 'potion', 36, 0, 0),
      ('00000000-0000-4000-8000-202608240023'::uuid, 'Chicken Brest', 'potion', 19, 0, 0),
      ('00000000-0000-4000-8000-202608240024'::uuid, 'Whole Chicken', 'kg', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240025'::uuid, 'cheese', 'potion', 6, 0, 0),
      ('00000000-0000-4000-8000-202608240026'::uuid, 'Light soy sauce', 'bottle', 1.25, 0, 0),
      ('00000000-0000-4000-8000-202608240027'::uuid, 'Beeny spice', 'pcs', 19, 0, 0),
      ('00000000-0000-4000-8000-202608240028'::uuid, 'Cooking oil', 'L', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240029'::uuid, 'Ketchup', 'L', 8, 0, 0),
      ('00000000-0000-4000-8000-202608240030'::uuid, 'Sugar', 'kg', 3, 0, 0),
      ('00000000-0000-4000-8000-202608240031'::uuid, 'Vanilla syrup', 'bottle', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240032'::uuid, 'Vanilla powder', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240033'::uuid, 'Chocolate syrup', 'pcs', 3, 0, 0),
      ('00000000-0000-4000-8000-202608240034'::uuid, 'Lettuce', 'pcs', 4, 0, 0),
      ('00000000-0000-4000-8000-202608240035'::uuid, 'Chicken eggs', 'pcs', 27, 0, 0),
      ('00000000-0000-4000-8000-202608240036'::uuid, 'Sausage', 'potion', 12, 0, 0),
      ('00000000-0000-4000-8000-202608240037'::uuid, 'Chicken wings', 'potion', 4, 0, 0),
      ('00000000-0000-4000-8000-202608240038'::uuid, 'Tuna', 'bottle', 3, 0, 0),
      ('00000000-0000-4000-8000-202608240039'::uuid, 'Onion', 'kg', 1, 0, 0),
      ('00000000-0000-4000-8000-202608240040'::uuid, 'Breat', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240041'::uuid, 'Carrots', 'kg', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240042'::uuid, 'Pepper green sweet', 'kg', 1.87, 0, 0),
      ('00000000-0000-4000-8000-202608240043'::uuid, 'Selver plate', 'pcs', 31, 0, 0),
      ('00000000-0000-4000-8000-202608240044'::uuid, 'garlic', 'pcs', 14, 0, 0),
      ('00000000-0000-4000-8000-202608240045'::uuid, 'Take away bags', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240046'::uuid, 'Packing bags', 'pcs', 430, 0, 0),
      ('00000000-0000-4000-8000-202608240047'::uuid, 'Strawberry syrup', 'bottle', 2, 0, 0),
      -- TOILETS ITEMS (9)
      ('00000000-0000-4000-8000-202608240048'::uuid, 'Toilet paper', 'pcs', 11, 0, 0),
      ('00000000-0000-4000-8000-202608240049'::uuid, 'Toilets ball', 'pcs', 4, 0, 0),
      ('00000000-0000-4000-8000-202608240050'::uuid, 'Garbage bags', 'pcs', 30, 0, 0),
      ('00000000-0000-4000-8000-202608240051'::uuid, 'Original big plate', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240052'::uuid, 'Plastic cap', 'pcs', 60, 0, 0),
      ('00000000-0000-4000-8000-202608240053'::uuid, 'Omo', 'kg', 2, 0, 0),
      ('00000000-0000-4000-8000-202608240054'::uuid, 'Laquita sop', 'L', 14.5, 0, 0),
      ('00000000-0000-4000-8000-202608240055'::uuid, 'Servite', 'pcs', 13, 0, 0),
      ('00000000-0000-4000-8000-202608240056'::uuid, 'Original small plate', 'pcs', 0, 0, 0),
      -- OTHER ITEMS (22)
      ('00000000-0000-4000-8000-202608240057'::uuid, 'BLACK PEPPER', 'bottle', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240058'::uuid, 'CHICKEN MASALA', 'bottle', 3, 0, 0),
      ('00000000-0000-4000-8000-202608240059'::uuid, 'TUMERIC POWDER', 'bottle', 3, 0, 0),
      ('00000000-0000-4000-8000-202608240060'::uuid, 'ROYCO', 'pcs', 1, 0, 0),
      ('00000000-0000-4000-8000-202608240061'::uuid, 'BLUE BAND', 'bottle', 2.5, 0, 0),
      ('00000000-0000-4000-8000-202608240062'::uuid, 'HOT SAUCE', 'pcs', 9, 0, 0),
      ('00000000-0000-4000-8000-202608240063'::uuid, 'POPCORN', 'kg', 0.5, 0, 0),
      ('00000000-0000-4000-8000-202608240064'::uuid, 'BAR B Q', 'bottle', 2, 0, 0),
      ('00000000-0000-4000-8000-202608240065'::uuid, 'PLASTIC SPON', 'pcs', 50, 0, 0),
      ('00000000-0000-4000-8000-202608240066'::uuid, 'DISPOSABAL FORK SPON', 'pcs', 45, 0, 0),
      ('00000000-0000-4000-8000-202608240067'::uuid, 'TUST BREAT', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240068'::uuid, 'ZUCCHINI', 'kg', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240069'::uuid, 'BANANA FRESH', 'pcs', 1, 0, 0),
      ('00000000-0000-4000-8000-202608240070'::uuid, 'CLEANING TOWELS', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240071'::uuid, 'MAYONNAISE', 'pcs', 1, 0, 0),
      ('00000000-0000-4000-8000-202608240072'::uuid, 'STYAL WIREC', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240073'::uuid, 'Original juice cap', 'pcs', 0, 0, 0),
      ('00000000-0000-4000-8000-202608240074'::uuid, 'TEA PUT', 'pcs', 5, 0, 0),
      ('00000000-0000-4000-8000-202608240075'::uuid, 'SOLT', 'kg', 1.5, 0, 0),
      ('00000000-0000-4000-8000-202608240076'::uuid, 'ORGANO', 'pcs', 4, 0, 0),
      ('00000000-0000-4000-8000-202608240077'::uuid, 'Ginger', 'kg', 0.2, 0, 0),
      ('00000000-0000-4000-8000-202608240078'::uuid, 'Grasp seed', 'box', 0, 0, 0)
    ON CONFLICT (id) DO UPDATE SET
      unit = EXCLUDED.unit,
      quantity = EXCLUDED.quantity,
      updated_at = now();
  END IF;

  IF to_regclass('public.warehouses') IS NOT NULL AND to_regclass('public.warehouse_inventory') IS NOT NULL THEN
    SELECT id::text INTO v_default_wh_id
    FROM public.warehouses
    ORDER BY COALESCE(is_default, false) DESC, created_at ASC
    LIMIT 1;

    IF v_default_wh_id IS NOT NULL THEN
      INSERT INTO public.warehouse_inventory (warehouse_id, inventory_id, quantity, min_level)
      SELECT v_default_wh_id, i.id, i.quantity, 0
      FROM public.inventory i
      WHERE i.id::text LIKE '00000000-0000-4000-8000-2026082400%'
      ON CONFLICT (warehouse_id, inventory_id) DO UPDATE SET
        quantity = EXCLUDED.quantity,
        updated_at = now();
    END IF;
  END IF;

  IF to_regclass('public.erp_store_state') IS NOT NULL THEN
    INSERT INTO public.erp_store_state (id, state, updated_at)
    VALUES (
      'real_inventory_stocktake_qty_2026_12_16',
      jsonb_build_object(
        'executed', true,
        'itemsCount', 78,
        'countedItems', 71,
        'stocktakeDate', '2026-12-16',
        'executedAt', now()
      ),
      now()
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
