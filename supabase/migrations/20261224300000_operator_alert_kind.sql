-- Its own file: Postgres can't use a new kind in the change that adds it.
alter type notification_kind add value if not exists 'operator_alert';
