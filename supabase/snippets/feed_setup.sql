 insert into libremiles_feed.editors (user_id, enabled)
 values ('fb042087-2acd-4480-9f7c-3dc4b693e308'::uuid, true)
 on conflict (user_id) do update set enabled = true;




insert into libremiles_feed.reporters (user_id, enabled)
values ('d635cbdf-4822-403b-bde2-31ca1197cd97'::uuid, true)
on conflict (user_id) do update set enabled = true;