-- Trigger functions are not part of the API; only the triggers should run them.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.stamp_user_vote() from public, anon, authenticated;
