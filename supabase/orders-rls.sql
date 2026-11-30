-- Jalankan di Supabase SQL Editor.
-- Tujuan: hanya user yang login yang boleh membuat order, dan hanya atas username miliknya sendiri.
-- Guard di checkout.html hanya UX; policy ini yang benar-benar menegakkan aturannya.

alter table public.orders enable row level security;

-- 1) Hapus policy insert lama yang mengizinkan anon / sembarang username.
--    Cek nama policy-nya di Authentication > Policies, lalu sesuaikan:
-- drop policy if exists "NAMA_POLICY_LAMA" on public.orders;

-- 2) Insert hanya untuk user login (bukan admin), dengan username = username profilnya.
create policy "user insert own orders" on public.orders
for insert to authenticated
with check (
  username = (select username from public.users_profile where id = auth.uid())
  and coalesce((select role from public.users_profile where id = auth.uid()), 'user') <> 'admin'
);

-- Catatan: policy SELECT (untuk dashboard.html) tidak diubah di sini.
-- Pastikan juga tabel users_profile mengizinkan user membaca barisnya sendiri:
-- create policy "read own profile" on public.users_profile for select to authenticated using (id = auth.uid());
