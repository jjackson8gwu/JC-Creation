-- Shared catalog for colors offered on made-to-order / generic-color products.
-- Existing product-specific options and inventory are independent.
create table public.filament_colors (
  id text primary key default gen_random_uuid()::text check (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  name text not null check (name = btrim(name) and char_length(name) between 1 and 100 and name !~ '[[:cntrl:]]'),
  image_url text not null check (
    image_url ~ '^/images/colors/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'
    or image_url ~ '^https://ldgdubwptbxqrtjghxau[.]supabase[.]co/storage/v1/object/public/color-images/[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$'
  ),
  is_available boolean not null default true,
  updated_at timestamptz not null default now()
);
create unique index filament_colors_name_unique on public.filament_colors (lower(name));
alter table public.filament_colors enable row level security;
revoke all on public.filament_colors from public, anon, authenticated;
grant select on public.filament_colors to anon, authenticated;
grant insert, update on public.filament_colors to authenticated;
create policy "Public reads available filament colors" on public.filament_colors for select to anon, authenticated using (is_available);
create policy "Store owner reads all filament colors" on public.filament_colors for select to authenticated using ((select auth.jwt())->'app_metadata'->>'jcc_admin' = 'true');
create policy "Store owner adds filament colors" on public.filament_colors for insert to authenticated with check ((select auth.jwt())->'app_metadata'->>'jcc_admin' = 'true');
create policy "Store owner updates filament colors" on public.filament_colors for update to authenticated using ((select auth.jwt())->'app_metadata'->>'jcc_admin' = 'true') with check ((select auth.jwt())->'app_metadata'->>'jcc_admin' = 'true');
create function public.touch_filament_color() returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.id <> old.id then raise exception 'Color ID is immutable'; end if;
  new.updated_at := clock_timestamp();
  return new;
end; $$;
revoke execute on function public.touch_filament_color() from public, anon, authenticated;
create trigger touch_filament_color before update on public.filament_colors for each row execute function public.touch_filament_color();

-- Dedicated public-read, owner-upload-only bucket. Do not change product-images policies.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('color-images', 'color-images', true, 5242880, array['image/jpeg','image/png','image/webp']);
create policy "Public reads color swatches" on storage.objects for select to anon, authenticated using (bucket_id = 'color-images');
create policy "Store owner uploads color swatches" on storage.objects for insert to authenticated
with check (bucket_id = 'color-images' and (select auth.jwt())->'app_metadata'->>'jcc_admin' = 'true'
  and name ~ '^[A-Za-z0-9_-]+[.](jpg|jpeg|png|webp)$');

-- Seed every existing displayed swatch, keeping existing dropdown IDs for older carts.
insert into public.filament_colors (id, name, image_url, is_available) values
  ('Amolen-Black-Red', 'Amolen Black Red', '/images/colors/Amolen-Black-Red.jpg', true),
  ('Amolen_Yellow_Feldspar_Rock', 'Amolen Yellow Feldspar Rock', '/images/colors/Amolen_Yellow_Feldspar_Rock.jpg', true),
  ('Bambu_Green', 'Bambu Green', '/images/colors/Bambu_Green.jpg', true),
  ('Beige', 'Beige', '/images/colors/Beige.jpg', true),
  ('Black', 'Black', '/images/colors/Black.jpg', true),
  ('Blue-Gray', 'Blue Gray', '/images/colors/Blue-Gray.jpg', true),
  ('Blue', 'Blue', '/images/colors/Blue.jpg', true),
  ('BrightGreen', 'Bright Green', '/images/colors/BrightGreen.jpg', true),
  ('Brown', 'Brown', '/images/colors/Brown.jpg', true),
  ('CobaltBlue', 'Cobalt Blue', '/images/colors/CobaltBlue.jpg', true),
  ('CocoaBrown', 'Cocoa Brown', '/images/colors/CocoaBrown.jpg', true),
  ('Cookiecad-DarkMagic', 'Cookiecad Dark Magic', '/images/colors/Cookiecad-Darkmagic.jpg', true),
  ('Cookiecad-Fairy-Floss', 'Cookiecad Fairy Floss', '/images/colors/Cookiecad-Fairy-Floss.jpg', true),
  ('Cookiecad-Green-Apple', 'Cookiecad Green Apple', '/images/colors/Cookiecad-Green-Apple.jpg', true),
  ('Cookiecad-Mint-Green-Elixir', 'Cookiecad Mint Green Elixir', '/images/colors/Cookiecad-Mint-Green-Elixir.jpg', true),
  ('Cookiecad-Pastel-Rainbow', 'Cookiecad Pastel Rainbow', '/images/colors/Cookiecad-Pastel-Rainbow.jpg', true),
  ('Cyan', 'Cyan', '/images/colors/Cyan.jpg', true),
  ('Dark_Gray', 'Dark Gray', '/images/colors/Dark_Gray.jpg', true),
  ('E-Sun_Pine_Green', 'E-Sun Pine Green', '/images/colors/E-Sun_Pine_Green.jpg', true),
  ('Elegoo-Beige', 'Elegoo Beige', '/images/colors/Elegoo-Beige.jpg', true),
  ('Glow-Green', 'Glow Green', '/images/colors/Glow-Green.jpg', true),
  ('Glow_Blue', 'Glow Blue', '/images/colors/Glow_Blue.jpg', true),
  ('Gold', 'Gold', '/images/colors/Gold.jpg', true),
  ('Gradient_Dusk_Glare', 'Gradient Dusk Glare', '/images/colors/Gradient_Dusk_Glare.jpg', true),
  ('Gradient_Green', 'Gradient Green', '/images/colors/Gradient_Green.jpg', true),
  ('Gradient_Ocean_to_Meadow', 'Gradient Ocean to Meadow', '/images/colors/Gradient_Ocean_to_Meadow.jpg', true),
  ('Gradient_Pink_Citrus', 'Gradient Pink Citrus', '/images/colors/Gradient_Pink_Citrus.jpg', true),
  ('Gradient_Solar_Breeze', 'Gradient Solar Breeze', '/images/colors/Gradient_Solar_Breeze.jpg', true),
  ('Gray', 'Gray', '/images/colors/Gray.jpg', true),
  ('HotPink', 'Hot Pink', '/images/colors/HotPink.jpg', true),
  ('IndigoPurple', 'Indigo Purple', '/images/colors/IndigoPurple.jpg', true),
  ('iSANMATE-Blue-Green-Pink', 'iSANMATE Blue-Green-Pink', '/images/colors/iSANMATE-Blue-Green-Pink.jpg', true),
  ('iSANMATE-Bluish-Green-Purple', 'iSANMATE Bluish-Green-Purple', '/images/colors/iSANMATE-Bluish-Green-Purple.jpg', true),
  ('iSANMATE-Gradient_Red-Orange', 'iSANMATE Gradient Red-Orange', '/images/colors/iSANMATE-Gradient_Red-Orange.jpg', true),
  ('Light_Gray', 'Light Gray', '/images/colors/light_gray.jpg', true),
  ('Magenta', 'Magenta', '/images/colors/Magenta.jpg', true),
  ('MaroonRed', 'Maroon Red', '/images/colors/MaroonRed.jpg', true),
  ('Matte-Apple-Green', 'Matte Apple Green', '/images/colors/Matte-Apple-Green.jpg', true),
  ('Matte-Caramel', 'Matte Caramel', '/images/colors/Matte-Caramel.jpg', true),
  ('Matte-Dark-Blue', 'Matte Dark Blue', '/images/colors/Matte-Dark-Blue.jpg', true),
  ('Matte-Dark-Green', 'Matte Dark Green', '/images/colors/Matte-Dark-Green.jpg', true),
  ('Matte-Desert-Tan', 'Matte Desert Tan', '/images/colors/Matte-Desert-Tan.jpg', true),
  ('Matte-Grass-Green', 'Matte Grass Green', '/images/colors/Matte-Grass-Green.jpg', true),
  ('Matte-Ice-Blue', 'Matte Ice Blue', '/images/colors/Matte-Ice-Blue.jpg', true),
  ('Matte-Latte-Brown', 'Matte Latte Brown', '/images/colors/Matte-Latte-Brown.jpg', true),
  ('Matte-Lemon-Yellow', 'Matte Lemon Yellow', '/images/colors/Matte-Lemon-Yellow.jpg', true),
  ('Matte-Lilac-Purple', 'Matte Lilac Purple', '/images/colors/Matte-Lilac-purple.jpg', true),
  ('Matte-Plum', 'Matte Plum', '/images/colors/Matte-Plum.jpg', true),
  ('Matte-Sakura-Pink', 'Matte Sakura Pink', '/images/colors/Matte-Sakura-Pink.jpg', true),
  ('Matte-Sky-Blue', 'Matte Sky Blue', '/images/colors/Matte-Sky-Blue.jpg', true),
  ('Orange', 'Orange', '/images/colors/Orange.jpg', true),
  ('Pink', 'Pink', '/images/colors/Pink.jpg', true),
  ('Polymaker_Gradient_Matte', 'Polymaker Gradient Matte', '/images/colors/Polymaker_Gradient_Matte.jpg', true),
  ('PumpkinOrange', 'Pumpkin Orange', '/images/colors/PumpkinOrange.jpg', true),
  ('Purple', 'Purple', '/images/colors/Purple.jpg', true),
  ('Red', 'Red', '/images/colors/Red.jpg', true),
  ('Silver', 'Silver', '/images/colors/Silver.jpg', true),
  ('SunflowerYellow', 'Sunflower Yellow', '/images/colors/SunflowerYellow.jpg', true),
  ('Sunlu-Purple-Green-Matte', 'Sunlu Purple-Green Matte', '/images/colors/Sunlu-Purple-Green-Matte.jpg', true),
  ('Sunlu-Yellow-Cyan-Matte', 'Sunlu Yellow-Cyan Matte', '/images/colors/Sunlu-Yellow-Cyan-Matte.jpg', true),
  ('Turquoise', 'Turquoise', '/images/colors/Turquoise.jpg', true),
  ('White', 'White', '/images/colors/White.jpg', true),
  ('Yellow', 'Yellow', '/images/colors/Yellow.jpg', true),
  ('Ziro-Colorful_Mist-Matte', 'Ziro Colorful Mist Matte', '/images/colors/Ziro-Colorful_Mist-Matte.jpg', true),
  ('Ziro-Matcha-Matte', 'Ziro Matcha Matte', '/images/colors/Ziro-Matcha-Matte.jpg', true),
  ('Ziro-Meadow_Mirage-Matte', 'Ziro Meadow Mirage Matte', '/images/colors/Ziro-Meadow_Mirage-Matte.jpg', true),
  ('Ziro-Neon-Matte', 'Ziro Neon Matte', '/images/colors/Ziro-Neon-Matte.jpg', true),
  ('Ziro-Northern_Lights-Matte', 'Ziro Northern Lights Matte', '/images/colors/Ziro-Northern_Lights-Matte.jpg', true),
  ('Ziro-Rainbow_Blaze-Matte', 'Ziro Rainbow Blaze Matte', '/images/colors/Ziro-Rainbow_Blaze-Matte.jpg', true),
  ('Ziro-Rosy-Cloud-Matte', 'Ziro Rosy Cloud Matte', '/images/colors/Ziro-Rosy-Cloud-Matte.jpg', true),
  ('Ziro-Rusted_Jungle-Matte', 'Ziro Rusted Jungle Matte', '/images/colors/Ziro-Rusted_Jungle-Matte.jpg', true),
  ('Ziro-Vibrant_Coral-Matte', 'Ziro Vibrant Coral Matte', '/images/colors/Ziro-Vibrant_Coral-Matte.jpg', true);
