// The script that breaks the engine.
function Item(name, count, price) { this.name = name; this.count = count; this.price = price; }
Item.prototype.total = function () { return this.count * this.price; };
var words = "apple pear plum grape melon lemon berry peach mango olive onion radish".split(" ");
function random(seed) { return function () { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; }
var next = random(42);
function makeStock(size) {
  var stock = [];
  for (var i = 0; i < size; ++i) stock.push(new Item(words[Math.floor(next() * words.length)] + "-" + i, Math.floor(next() * 90), next() * 20));
  return stock;
}
function groupBy(list, key) {
  return list.reduce(function (groups, one) { var k = key(one); (groups[k] = groups[k] || []).push(one); return groups; }, {});
}
var cache = { seen: {}, hits: 0, lookup: function (item) { if (this.seen[item.name]) this.hits++; return this.seen[item.name] = item.total(); } };
function clean(list, limit) {
  while (list.length > limit) list.pop();
  cache.seen = {};
  return list;
}
function byTotal(list) {
  var calls = 0;
  return list.sort(function (a, b) {
    if (++calls % 50 === 0) clean(list, 4);
    return cache.lookup(a) - cache.lookup(b) || (a.name < b.name ? -1 : 1);
  });
}
var lines = [];
for (var round = 0; round < 30; ++round) {
  var stock = makeStock(40 + round);
  var groups = groupBy(stock, function (item) { return item.name.replace(/-\d+$/, function (tail) { return tail.length > 2 ? "+" : ""; }); });
  Object.keys(groups).forEach(function (name) { lines.push(name + ": " + groups[name].map(function (item) { return item.total().toFixed(2); }).join(", ")); });
  var best = byTotal(makeStock(50 + round)).filter(function (item) { return item.count > 3; });
  lines.push("best of " + round + ": " + best.map(function (item) { return item.name.toUpperCase(); }).join(" "));
  lines = lines.slice(-20);
}
print(lines.join("\n"));
