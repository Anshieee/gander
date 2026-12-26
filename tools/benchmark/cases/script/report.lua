-- Makes a report of orders, as text and as a table.
local names = { "bolt", "washer", "bracket", "hinge", "spring", "gasket" }
local seed = 71
local function random(limit)
  seed = (seed * 1103515245 + 12345) % 2147483648
  return seed // 65536 % limit + 1
end

local orders = {}
for i = 1, 240 do
  orders[i] = { id = i, item = names[random(#names)], count = random(90), notes = {} }
  for n = 1, random(4) do orders[i].notes[n] = ("note %d of %s"):format(n, orders[i].item) end
end

local totals = {}
for _, order in ipairs(orders) do totals[order.item] = (totals[order.item] or 0) + order.count end
for _, name in ipairs(names) do print(name, totals[name]) end

local function line(order)
  return ("%4d|%-10s|%3d|%s"):format(order.id, order.item, order.count, table.concat(order.notes, "; "))
end

local pages = {}
for page = 1, 12 do
  local lines = {}
  for i = 1, page * 3 do lines[i] = line(orders[(page * 17 + i) % #orders + 1]) end
  pages[page] = table.concat(lines, "\n")
  pages[page] = pages[page]:gsub("note (%d)", "%1."):upper()
end

local sizes = {}
for page, text in ipairs(pages) do sizes[page] = #text end
print(table.concat(sizes, " "))
print(#table.concat(pages, "\n" .. ("="):rep(40) .. "\n"))
local copies = {}
for i = 1, 200 do copies[i] = table.concat({ pages[i % 12 + 1], pages[(i * 5) % 12 + 1], ("-"):rep(i * 9) }, "\n") end
print(#copies)
