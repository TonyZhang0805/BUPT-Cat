// 筛选 chips 的纯函数：active 由调用方显式传入目标 key。
//
// 之前页面的写法是 setData({ typeFilter: type, typeTabs: this.buildTabs() })，
// buildTabs() 读的是 setData 之前的旧值，导致「高亮慢一拍 / 点了切不过去」：
// 选中的是高亮上一个 chip，列表却按新条件过滤。这里把 active 参数显式化，避免回归。

function buildChips(defs, activeKey) {
  return (defs || []).map((item) => ({
    key: item.key,
    label: item.label,
    active: item.key === activeKey,
  }));
}

module.exports = { buildChips };
