-- SkinClin AI: private storage for the medical-library index (kb.json from tools/build_kb.py).
-- Run once in the SQL Editor, then upload kb.json to the "knowledge" bucket in the dashboard
-- (Storage → knowledge → Upload). Only signed-in app users can read it, via a short-lived
-- signed URL; nobody can upload from the app.
--
-- In .env:  EXPO_PUBLIC_KB_STORAGE_PATH=knowledge/kb.json

insert into storage.buckets (id, name, public)
values ('knowledge', 'knowledge', false)
on conflict (id) do update set public = false;

drop policy if exists "knowledge: signed-in users can read" on storage.objects;
create policy "knowledge: signed-in users can read" on storage.objects
  for select to authenticated using (bucket_id = 'knowledge');
