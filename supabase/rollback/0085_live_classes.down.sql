-- Undoes 0085. Meeting links and the join log are lost.
drop function public.set_group_live_link(uuid, text), public.set_lesson_live_link(uuid, text, text),
  public.my_live_lessons(), public.join_lesson(uuid);
drop table public.lesson_joins;
drop table public.live_links;
drop function app.notify_live_link(uuid, boolean), app.lesson_live_url(uuid), app.can_view_lesson_work(uuid), app.can_set_live_link(uuid);
delete from public.notifications where data->>'kind' = 'live_link_changed';
