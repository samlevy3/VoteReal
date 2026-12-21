insert into public.jurisdictions (id, name, body_name, member_noun, source, source_url, sort_order) values
  ('seattle', 'Seattle',       'City Council',          'Councilmember', 'legistar', 'https://seattle.legistar.com', 1),
  ('dc',      'Washington, DC', 'Council of the District of Columbia', 'Councilmember', 'dc_lims', 'https://lims.dccouncil.gov', 2),
  ('sf',      'San Francisco', 'Board of Supervisors',  'Supervisor',    'legistar', 'https://sfgov.legistar.com', 3)
on conflict (id) do update set
  name = excluded.name, body_name = excluded.body_name, member_noun = excluded.member_noun,
  source = excluded.source, source_url = excluded.source_url, sort_order = excluded.sort_order;
