-- Undoes 0084. Roll back 0085 first (it uses app.is_https_url,
-- app.is_student_of_group and app.can_view_group_work).
-- Units, materials and progress are lost. The bucket and its files stay, like
-- after 0017: without the policies nobody but the service role can read them;
-- empty and delete it in the dashboard if it is not coming back.
drop policy learning_materials_file_select on storage.objects;
drop policy learning_materials_file_insert on storage.objects;
drop policy learning_materials_file_delete on storage.objects;
drop function public.save_learning_unit(uuid, uuid, text, text), public.publish_learning_unit(uuid, boolean),
  public.move_learning_unit(uuid, boolean), public.delete_learning_unit(uuid), public.copy_learning_unit(uuid, uuid),
  public.save_learning_material(uuid, uuid, text, text, text, text, text, text, text),
  public.move_learning_material(uuid, boolean), public.delete_learning_material(uuid), public.set_material_done(uuid, boolean),
  public.group_material_progress(uuid), public.material_counts(uuid), app.teach_unit(uuid);
drop table public.learning_progress;
drop table public.learning_materials;
drop table public.learning_units;
drop function app.can_open_material_file(text), app.material_file_used(text), app.can_store_material(text),
  app.material_path(text), app.can_read_unit(uuid), app.can_view_group_work(uuid), app.is_student_of_group(uuid),
  app.is_https_url(text);
delete from public.notifications where data->>'kind' = 'materials_new';
