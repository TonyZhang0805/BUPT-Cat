// 列表 / 纪念墙复用的猫卡片。文案由页面通过 labels 传入，保证切语言时一起刷新。
Component({
  properties: {
    cat: { type: Object, value: {} },
    coverUrl: { type: String, value: '/images/cat-placeholder.png' },
    labels: { type: Object, value: {} },
  },

  methods: {
    onTap() {
      this.triggerEvent('select', { id: this.data.cat && this.data.cat._id });
    },
  },
});
