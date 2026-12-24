-- One pin for one building, always. A pin 200 to 400 metres from one flat can be up to 50 metres
-- nearer or further from the next, and asking for exactly 200 to 400 again gave that one its own.
create or replace function blurred_point(p_lat double precision, p_lng double precision, out lat double precision, out lng double precision)
language plpgsql security definer set search_path = '' as $$
declare metres double precision := 200 + 200 * random(); way double precision := 2 * pi() * random();
  east double precision := 111320 * cos(radians(p_lat));
begin
  select l.public_lat, l.public_lng into lat, lng
    from public.listing_private p join public.listings l on l.id = p.listing_id
   where not l.is_sample
     and sqrt(((p.exact_lat - p_lat) * 111320) ^ 2 + ((p.exact_lng - p_lng) * east) ^ 2) <= 50
     and sqrt(((l.public_lat - p_lat) * 111320) ^ 2 + ((l.public_lng - p_lng) * east) ^ 2) between 149 and 451
   order by l.created_at, l.id limit 1;
  if found then return; end if;
  lat := p_lat + metres * cos(way) / 111320;
  lng := p_lng + metres * sin(way) / east;
end $$;
