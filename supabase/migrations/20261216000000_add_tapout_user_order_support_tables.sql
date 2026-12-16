-- Add private user, order, support, and activity records to TAPOUT's Supabase
-- project. The existing TAPOUT catalog remains in its current PostgreSQL
-- database: this migration intentionally creates no products or catalog tables.

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  full_name text CHECK (full_name IS NULL OR char_length(full_name) <= 160),
  email text,
  phone_number text CHECK (phone_number IS NULL OR char_length(phone_number) <= 40),
  profile_picture_url text,
  registered_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.profiles IS
  'User profile fields linked to Supabase Auth. Email and registration date are synchronized from auth.users.';

CREATE TABLE IF NOT EXISTS public.user_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  input_type text NOT NULL CHECK (char_length(input_type) BETWEEN 1 AND 80),
  data jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(data) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.user_inputs IS
  'User-owned form submissions and preferences. Do not store passwords, payment credentials, or access tokens in data.';

CREATE TABLE IF NOT EXISTS public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  order_number text UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled')),
  payment_status text NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'authorized', 'paid', 'failed', 'refunded')),
  currency text NOT NULL DEFAULT 'KWD'
    CHECK (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(12, 3) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount numeric(12, 3) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  shipping_amount numeric(12, 3) NOT NULL DEFAULT 0 CHECK (shipping_amount >= 0),
  total_amount numeric(12, 3) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  product_id text NOT NULL,
  product_name text NOT NULL CHECK (char_length(product_name) BETWEEN 1 AND 240),
  unit_price numeric(12, 3) NOT NULL CHECK (unit_price >= 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  line_total numeric(15, 3)
    GENERATED ALWAYS AS (unit_price * quantity) STORED,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.order_items.product_id IS
  'External catalog product ID. No products table or catalog copy is created in this Supabase project.';

COMMENT ON TABLE public.order_items IS
  'Order-time item snapshots for receipts; these rows do not mirror or replace catalog products.';

CREATE TABLE IF NOT EXISTS public.transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (char_length(provider) BETWEEN 1 AND 80),
  provider_reference text,
  transaction_type text NOT NULL DEFAULT 'charge'
    CHECK (transaction_type IN ('authorization', 'charge', 'refund', 'adjustment')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed', 'cancelled')),
  amount numeric(12, 3) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'KWD'
    CHECK (currency ~ '^[A-Z]{3}$'),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(details) = 'object'),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON COLUMN public.transactions.details IS
  'Non-sensitive provider metadata only. Never store card numbers, CVV, passwords, or secret keys.';

CREATE TABLE IF NOT EXISTS public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  sender_name text CHECK (sender_name IS NULL OR char_length(sender_name) <= 160),
  sender_email text CHECK (sender_email IS NULL OR char_length(sender_email) <= 320),
  category text NOT NULL DEFAULT 'contact'
    CHECK (category IN ('contact', 'inquiry', 'feedback', 'support')),
  subject text CHECK (subject IS NULL OR char_length(subject) <= 200),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 10000),
  status text NOT NULL DEFAULT 'new'
    CHECK (status IN ('new', 'in_progress', 'resolved', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.activity_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (char_length(event_type) BETWEEN 1 AND 100),
  details jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(details) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS user_inputs_user_created_idx
  ON public.user_inputs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS user_inputs_user_type_created_idx
  ON public.user_inputs (user_id, input_type, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_user_created_idx
  ON public.orders (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_status_payment_idx
  ON public.orders (status, payment_status, created_at DESC);
CREATE INDEX IF NOT EXISTS order_items_order_idx
  ON public.order_items (order_id);
CREATE INDEX IF NOT EXISTS transactions_order_created_idx
  ON public.transactions (order_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS transactions_provider_reference_idx
  ON public.transactions (provider, provider_reference)
  WHERE provider_reference IS NOT NULL;
CREATE INDEX IF NOT EXISTS support_messages_user_created_idx
  ON public.support_messages (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_messages_status_created_idx
  ON public.support_messages (status, created_at DESC);
CREATE INDEX IF NOT EXISTS activity_history_user_created_idx
  ON public.activity_history (user_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.tapout_set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tapout_sync_auth_user_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  metadata_name text;
  metadata_picture text;
  metadata_phone text;
BEGIN
  metadata_name := NULLIF(
    pg_catalog.btrim(
      COALESCE(
        NEW.raw_user_meta_data ->> 'full_name',
        NEW.raw_user_meta_data ->> 'name'
      )
    ),
    ''
  );
  metadata_picture := NULLIF(
    pg_catalog.btrim(
      COALESCE(
        NEW.raw_user_meta_data ->> 'profile_picture_url',
        NEW.raw_user_meta_data ->> 'avatar_url'
      )
    ),
    ''
  );
  metadata_phone := NULLIF(
    pg_catalog.btrim(NEW.raw_user_meta_data ->> 'phone_number'),
    ''
  );

  INSERT INTO public.profiles AS profile (
    id,
    full_name,
    email,
    phone_number,
    profile_picture_url,
    registered_at
  )
  VALUES (
    NEW.id,
    metadata_name,
    NEW.email,
    COALESCE(NEW.phone, metadata_phone),
    metadata_picture,
    COALESCE(NEW.created_at, pg_catalog.now())
  )
  ON CONFLICT (id) DO UPDATE
  SET
    full_name = COALESCE(EXCLUDED.full_name, profile.full_name),
    email = EXCLUDED.email,
    phone_number = COALESCE(EXCLUDED.phone_number, profile.phone_number),
    profile_picture_url = COALESCE(
      EXCLUDED.profile_picture_url,
      profile.profile_picture_url
    ),
    updated_at = pg_catalog.now();

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tapout_log_profile_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  changed_fields text[];
BEGIN
  changed_fields := pg_catalog.array_remove(
    ARRAY[
      CASE WHEN NEW.full_name IS DISTINCT FROM OLD.full_name THEN 'full_name' END,
      CASE WHEN NEW.email IS DISTINCT FROM OLD.email THEN 'email' END,
      CASE WHEN NEW.phone_number IS DISTINCT FROM OLD.phone_number THEN 'phone_number' END,
      CASE WHEN NEW.profile_picture_url IS DISTINCT FROM OLD.profile_picture_url
        THEN 'profile_picture_url'
      END
    ],
    NULL
  );

  IF pg_catalog.cardinality(changed_fields) > 0 THEN
    INSERT INTO public.activity_history (user_id, event_type, details)
    VALUES (
      NEW.id,
      'profile.updated',
      pg_catalog.jsonb_build_object('changed_fields', changed_fields)
    );
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tapout_log_order_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  activity_type text;
BEGIN
  IF NEW.user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    activity_type := 'order.created';
  ELSIF NEW.status IS DISTINCT FROM OLD.status
     OR NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
    activity_type := 'order.status_changed';
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.activity_history (user_id, event_type, details)
  VALUES (
    NEW.user_id,
    activity_type,
    pg_catalog.jsonb_build_object(
      'order_id', NEW.id,
      'status', NEW.status,
      'payment_status', NEW.payment_status,
      'total_amount', NEW.total_amount,
      'currency', NEW.currency
    )
  );
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.tapout_log_transaction_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  order_owner uuid;
  activity_type text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    activity_type := 'transaction.created';
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    activity_type := 'transaction.status_changed';
  ELSE
    RETURN NEW;
  END IF;

  SELECT user_id
  INTO order_owner
  FROM public.orders
  WHERE id = NEW.order_id;

  IF order_owner IS NOT NULL THEN
    INSERT INTO public.activity_history (user_id, event_type, details)
    VALUES (
      order_owner,
      activity_type,
      pg_catalog.jsonb_build_object(
        'transaction_id', NEW.id,
        'order_id', NEW.order_id,
        'status', NEW.status,
        'amount', NEW.amount,
        'currency', NEW.currency
      )
    );
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tapout_set_updated_at();

CREATE TRIGGER profiles_log_activity
  AFTER UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.tapout_log_profile_activity();

CREATE TRIGGER user_inputs_set_updated_at
  BEFORE UPDATE ON public.user_inputs
  FOR EACH ROW EXECUTE FUNCTION public.tapout_set_updated_at();

CREATE TRIGGER orders_set_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.tapout_set_updated_at();

CREATE TRIGGER orders_log_activity_insert
  AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.tapout_log_order_activity();
CREATE TRIGGER orders_log_activity_update
  AFTER UPDATE OF status, payment_status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.tapout_log_order_activity();

CREATE TRIGGER transactions_log_activity_insert
  AFTER INSERT ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.tapout_log_transaction_activity();
CREATE TRIGGER transactions_log_activity_update
  AFTER UPDATE OF status ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.tapout_log_transaction_activity();

CREATE TRIGGER support_messages_set_updated_at
  BEFORE UPDATE ON public.support_messages
  FOR EACH ROW EXECUTE FUNCTION public.tapout_set_updated_at();

CREATE TRIGGER tapout_on_auth_user_created_profile
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tapout_sync_auth_user_profile();

CREATE TRIGGER tapout_on_auth_user_updated_profile
  AFTER UPDATE OF email, phone, raw_user_meta_data ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.tapout_sync_auth_user_profile();

INSERT INTO public.profiles (
  id,
  full_name,
  email,
  phone_number,
  profile_picture_url,
  registered_at
)
SELECT
  users.id,
  NULLIF(
    pg_catalog.btrim(
      COALESCE(
        users.raw_user_meta_data ->> 'full_name',
        users.raw_user_meta_data ->> 'name'
      )
    ),
    ''
  ),
  users.email,
  users.phone,
  NULLIF(
    pg_catalog.btrim(
      COALESCE(
        users.raw_user_meta_data ->> 'profile_picture_url',
        users.raw_user_meta_data ->> 'avatar_url'
      )
    ),
    ''
  ),
  COALESCE(users.created_at, pg_catalog.now())
FROM auth.users AS users
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY profiles_select_own
  ON public.profiles FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = id);

CREATE POLICY profiles_update_own
  ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

CREATE POLICY user_inputs_select_own
  ON public.user_inputs FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY user_inputs_insert_own
  ON public.user_inputs FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY user_inputs_update_own
  ON public.user_inputs FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY user_inputs_delete_own
  ON public.user_inputs FOR DELETE TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY orders_select_own
  ON public.orders FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY order_items_select_own
  ON public.order_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders
      WHERE orders.id = order_items.order_id
        AND orders.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY transactions_select_own
  ON public.transactions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders
      WHERE orders.id = transactions.order_id
        AND orders.user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY support_messages_select_own
  ON public.support_messages FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY support_messages_insert_own
  ON public.support_messages FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY support_messages_insert_guest
  ON public.support_messages FOR INSERT TO anon
  WITH CHECK (user_id IS NULL);

CREATE POLICY activity_history_select_own
  ON public.activity_history FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE ALL ON TABLE
  public.profiles,
  public.user_inputs,
  public.orders,
  public.order_items,
  public.transactions,
  public.support_messages,
  public.activity_history
FROM anon, authenticated;

GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT UPDATE (full_name, phone_number, profile_picture_url)
  ON TABLE public.profiles TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.user_inputs TO authenticated;
GRANT SELECT ON TABLE public.orders TO authenticated;
GRANT SELECT ON TABLE public.order_items TO authenticated;
GRANT SELECT ON TABLE public.transactions TO authenticated;
GRANT SELECT ON TABLE public.support_messages TO authenticated;
GRANT INSERT (user_id, sender_name, sender_email, category, subject, message)
  ON TABLE public.support_messages TO authenticated;
GRANT INSERT (user_id, sender_name, sender_email, category, subject, message)
  ON TABLE public.support_messages TO anon;
GRANT SELECT ON TABLE public.activity_history TO authenticated;

GRANT ALL ON TABLE
  public.profiles,
  public.user_inputs,
  public.orders,
  public.order_items,
  public.transactions,
  public.support_messages,
  public.activity_history
TO service_role;

REVOKE EXECUTE ON FUNCTION public.tapout_set_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tapout_sync_auth_user_profile() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tapout_log_profile_activity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tapout_log_order_activity() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tapout_log_transaction_activity() FROM PUBLIC, anon, authenticated;
