create table parts(id integer primary key, name text, notes text, price real);
with recursive n(i) as (select 1 union all select i + 1 from n where i < 400)
insert into parts(name, notes, price) select 'part ' || i, printf('%.*c', 40 + i % 30, 'x') || ' - ' || i || ' - ' || (i * 7919 % 1000), i * 1.5 from n;
create index by_name on parts(name);
create table labels(id integer primary key, text text);
insert into labels select id, upper(name) || ': ' || replace(notes, ' - ', ' / ') from parts;
insert into labels(text) values ('north;south;east;west;up;down;left;right');
update labels set text = replace(text, ';', '; the shelf of the store that is at the side that has the name ') where text like 'north%';
select count(*), sum(length(text)) from labels;
select name, group_concat(notes, ' | ') from parts where id % 50 = 0 group by substr(name, 1, 6);
drop table labels;
