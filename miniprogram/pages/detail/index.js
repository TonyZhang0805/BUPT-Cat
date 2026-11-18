const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { PLACEHOLDER, resolveCoverPhoto, resolveTempUrls, displayNickname } = require('../../utils/cats');
const { tagLabel } = require('../../utils/tags');
const { breedLabel } = require('../../utils/breeds');
const { relationLabel } = require('../../utils/relations');
const photoMonth = require('../../utils/photo-month');
const ROLE_ADMIN = (user) => user && (user.role === 'admin' || user.role === 'owner');

function buildText() {
  return {
    intro: t('cat.intro'),
    photos: t('cat.photos'),
    location: t('cat.location'),
    relations: t('cat.relations'),
    personality: t('cat.personality'),
    comments: t('comment.title'),
    commentPlaceholder: t('comment.placeholder'),
    send: t('comment.send'),
    emptyComments: t('comment.empty'),
    noPhotos: t('cat.noPhotos'),
    notFound: t('cat.notFound'),
    deleteCommentConfirm: t('comment.deleteConfirm'),
    deleteCommentTitle: t('comment.deleteTitle'),
    confirm: t('common.confirm'),
    cancel: t('common.cancel'),
    uploadPhoto: t('btn.uploadPhoto'),
    setCover: t('btn.setCover'),
    coverBadge: t('photo.coverBadge'),
    pendingBadge: t('photo.pendingBadge'),
    deletePhotoConfirm: t('photo.deleteConfirm'),
    deletePhoto: t('common.delete'),
    deleteComment: t('common.delete'),
    deletedPhoto: t('photo.deleted'),
    editCat: t('detail.editCat'),
    deleteCat: t('detail.deleteCat'),
    deleteSuccess: t('detail.deleteSuccess'),
    retry: t('common.retry'),
    deleteConfirm: t('detail.deleteConfirm'),
    expandAll: t('photo.expandAll'),
  };
}

Page({
  data: {
    id: '',
    txt: {},
    cat: null,
    coverUrl: PLACEHOLDER,
    photoUrls: [],
    // 折叠展示：超过 3 行只显示前 3 行，展开按钮跳照片墙
    photoDisplay: [],
    photoOverflow: false,
    photoTotalLabel: '',
    expandLabel: '',
    tags: [],
    sexIcon: '',
    likeTotal: 0,
    birthLabel: '',
    relations: [],
    comments: [],
    commentDraft: '',
    commentsLoading: false,
    isAdmin: false,
    loadError: '',
  },

  onLoad(query) {
    this.setData({ id: (query && query.id) || '', txt: buildText() });
    this.refreshLang();
    // 冷启动直达详情时 globalData.user 可能还没就绪，先补一次身份（否则管理员看不到编辑/删除入口）
    this.ensureUser().then(() => this.loadAll());
  },

  // 从编辑/审核页返回时重新拉数据；首次 onLoad 已经加载过，不重复请求
  onShow() {
    if (!this.loadedOnce) {
      this.loadedOnce = true;
      return;
    }
    this.ensureUser().then(() => {
      this.loadCat();
      this.loadComments();
    });
  },

  async ensureUser() {
    const app = getApp();
    if (app.globalData.user || !getToken()) return;
    try {
      const { user } = await callApi('getMe');
      app.globalData.user = user;
      if (this.data.cat) this.decorate(this.data.cat);
    } catch (e) {
      /* 未登录时忽略 */
    }
  },

  refreshLang() {
    this.setData({ txt: buildText() });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    if (this.data.cat) this.decorate(this.data.cat);
    if (this.data.photoUrls && this.data.photoUrls.length) {
      const photoUrls = this.data.photoUrls.map((photo) => ({
        ...photo,
        monthLabel: photo.takenMonth ? photoMonth.monthLabel(photo.takenMonth) : '',
      }));
      this.setData({ photoUrls });
      this.applyPhotoDisplay();
    }
    if (this.rawRelations) this.setData({ relations: this.buildRelationCards() });
    if (this.data.comments && this.data.comments.length) {
      this.setData({
        comments: this.data.comments.map((c) => ({
          ...c,
          nickname: displayNickname(c.rawNickname !== undefined ? c.rawNickname : c.nickname),
        })),
      });
    }
  },

  async loadAll() {
    await this.loadCat();
    this.loadComments();
  },

  decorate(cat) {
    const tags = (cat.personalityTags || []).map((key) => tagLabel(key));
    const user = getApp().globalData.user;
    const cover = resolveCoverPhoto(cat);
    this.setData({
      cat,
      tags,
      sexIcon: cat.sex === 'male' ? '/images/sex-male.png' : cat.sex === 'female' ? '/images/sex-female.png' : '',
      likeTotal: cat.likeTotal || 0,
      birthLabel:
        cat.birthYear && cat.birthMonth ? t('cat.birth', { y: cat.birthYear, m: cat.birthMonth }) : '',
      isAdmin: ROLE_ADMIN(user),
      uploaderNickname: displayNickname((cover && cover.uploaderNickname) || null),
      // 品种标签：性别右侧；未知（null）不显示
      breedLabel: cat.breed ? breedLabel(cat.breed) : '',
      favoriteTotal: cat.favoriteTotal || 0,
      labels: {
        inCatStar: t('cat.inCatStar'),
        neutered: t('cat.neutered'),
        notNeutered: t('cat.notNeutered'),
        adopted: t('cat.adopted'),
        notAdopted: t('cat.notAdopted'),
        missing: t('cat.missing'),
      },
    });
  },

  // 关系卡：圆头像/名字/关系（type 是按对方性别由服务端逆推后的显示类型）
  buildRelationCards() {
    const urlMap = this.relationUrlMap || {};
    return (this.rawRelations || []).map((rel) => ({
      catId: rel.catId,
      name: rel.name,
      sex: rel.sex,
      campus: rel.campus,
      typeLabel: relationLabel(rel.type),
      coverUrl: (rel.coverFileId && urlMap[rel.coverFileId]) || PLACEHOLDER,
    }));
  },

  async loadCat() {
    if (!this.data.id) {
      this.setData({ loadError: t('cat.notFound') });
      return;
    }
    const seq = (this.catLoadSeq || 0) + 1;
    this.catLoadSeq = seq;
    this.catLoading = true;
    try {
      const res = await callApi('getCat', { id: this.data.id });
      const cat = res.cat;
      // 服务端把 relations 作为 getCat 的顶层字段返回（不是 cat.relations）；兼容老形状
      const relations = (res && res.relations) || cat.relations || [];
      const coverPhoto = resolveCoverPhoto(cat);
      const coverFileId = coverPhoto ? coverPhoto.fileId : null;
      const allFileIds = (cat.photos || []).map((p) => p.fileId).concat(relations.map((r) => r && r.coverFileId));
      const urlMap = await resolveTempUrls(allFileIds.concat([coverFileId]));
      if (seq !== this.catLoadSeq) return;
      // 关系原始数据留一份：切语言时只重建 typeLabel，不用重新请求
      this.rawRelations = relations;
      this.relationUrlMap = urlMap;
      const photoUrls = (cat.photos || []).map((p) => ({
        photoId: p.photoId,
        url: urlMap[p.fileId] || PLACEHOLDER,
        isCover: !!coverPhoto && coverPhoto.photoId === p.photoId,
        pending: p.status !== 'approved',
        takenMonth: photoMonth.photoMonth(p),
        monthLabel: photoMonth.monthLabel(photoMonth.photoMonth(p)),
      }));
      this.setData({
        loadError: '',
        coverUrl: (coverFileId && urlMap[coverFileId]) || PLACEHOLDER,
        photoUrls,
        relations: this.buildRelationCards(),
      });
      this.applyPhotoDisplay();
      this.decorate(cat);
    } catch (e) {
      if (seq !== this.catLoadSeq) return;
      // 加载失败清掉旧档案，避免「已失效内容 + 错误提示」同时可点（复查修复）
      this.setData({ loadError: t(keyForError(e)), cat: null });
    } finally {
      if (seq === this.catLoadSeq) this.catLoading = false;
    }
  },

  // 照片墙折叠：最多渲染 3 行；「查看/展开全部」按钮只要有照片就显示（v2.10），
  // 点击都进入同一个按月分组的照片墙页（管理员可在那里批量删除照片）
  applyPhotoDisplay() {
    const photos = this.data.photoUrls || [];
    const isAdmin = ROLE_ADMIN(getApp().globalData.user);
    const folded = photoMonth.collapsePhotos(photos, isAdmin);
    this.setData({
      photoDisplay: folded.display,
      photoOverflow: folded.overflow,
      photoTotalLabel: photos.length ? t('gallery.total', { n: photos.length }) : '',
      expandLabel: photos.length
        ? t(folded.overflow ? 'photo.expandAll' : 'photo.viewAll', { n: photos.length })
        : '',
    });
  },

  onOpenGallery() {
    if (!this.data.id) return;
    wx.navigateTo({ url: `/pages/gallery/index?catId=${this.data.id}` });
  },

  async loadComments() {
    if (!this.data.id) return;
    const seq = (this.commentsLoadSeq || 0) + 1;
    this.commentsLoadSeq = seq;
    this.setData({ commentsLoading: true });
    try {
      const { comments } = await callApi('listComments', { catId: this.data.id });
      if (seq !== this.commentsLoadSeq) return;
      this.setData({
        comments: (comments || []).map((c) => ({
          ...c,
          rawNickname: c.nickname,
          nickname: displayNickname(c.nickname),
        })),
        commentsLoading: false,
      });
    } catch (e) {
      if (seq !== this.commentsLoadSeq) return;
      this.setData({ commentsLoading: false });
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 左爱心 = +1，右心碎 = -1；只能取消自己点过的数量（后端兜底，前端按 myLikeCount 置灰）
  onLikeTap() {
    this.changeLike('like');
  },

  onUnlikeTap() {
    this.changeLike('unlike');
  },

  async changeLike(action) {
    const cat = this.data.cat;
    if (!cat) return;
    if (!getToken()) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    const seq = (this.likeSeq = (this.likeSeq || 0) + 1);
    try {
      const res = await callApi(action, { catId: cat._id });
      if (seq !== this.likeSeq) return; // 连点只应用最后一次请求的结果
      this.setData({
        likeTotal: res.likeTotal,
        'cat.likeTotal': res.likeTotal,
        'cat.myLikeCount': res.count,
      });
      // 详情刷新与点赞并发：旧快照晚到会覆盖刚应用的计数 → 重拉一次
      if (this.catLoading) this.loadCat();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 收藏 / 取消收藏（F39）：未登录跳登录；以服务端返回为准，连点只应用最后一次
  onFavoriteTap() {
    const cat = this.data.cat;
    if (!cat) return;
    if (this.favBusy) return; // 请求中忽略连点，避免两次都按旧状态发同向请求
    this.changeFavorite(cat.myFavorited ? 'unfavorite' : 'favorite');
  },

  async changeFavorite(action) {
    const cat = this.data.cat;
    if (!cat) return;
    this.favBusy = true;
    if (!getToken()) {
      wx.showToast({ title: t('fav.loginRequired'), icon: 'none' });
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    const seq = (this.favSeq = (this.favSeq || 0) + 1);
    try {
      const res = await callApi(action, { catId: cat._id });
      if (seq !== this.favSeq) return; // 连点只应用最后一次请求的结果
      this.setData({
        favoriteTotal: res.favoriteTotal,
        'cat.favoriteTotal': res.favoriteTotal,
        'cat.myFavorited': !!res.favorited,
      });
      if (this.catLoading) this.loadCat();
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    } finally {
      this.favBusy = false;
    }
  },

  onRelationTap(e) {
    const catId = e.currentTarget.dataset.catId;
    if (!catId) return;
    wx.navigateTo({ url: `/pages/detail/index?id=${catId}` });
  },

  onEditCat() {
    if (!this.data.cat) return;
    wx.navigateTo({ url: `/pages/submit/index?id=${this.data.cat._id}` });
  },

  onDeleteCat() {
    const that = this;
    wx.showModal({
      title: that.data.txt.deleteCat,
      content: that.data.txt.deleteConfirm,
      success(res) {
        if (!res.confirm) return;
        callApi('deleteCat', { id: that.data.id })
          .then(() => {
            wx.showToast({ title: that.data.txt.deleteSuccess, icon: 'success' });
            setTimeout(() => wx.navigateBack(), 600);
          })
          .catch((err) => wx.showToast({ title: t(keyForError(err)), icon: 'none' }));
      },
    });
  },

  onCommentInput(e) {
    this.setData({ commentDraft: e.detail.value });
  },

  // 整屏预览：缩略图与封面共用（用户反馈「照片格子点不动」）
  previewAt(currentUrl) {
    // 只预览真正解析成功的云图；占位图不放进预览列表，定位失败也不回退到第一张
    const urls = (this.data.photoUrls || [])
      .map((p) => p.url)
      .filter((url) => url && url !== PLACEHOLDER);
    if (!urls.length || !currentUrl || currentUrl === PLACEHOLDER) return false;
    const current = urls.indexOf(currentUrl) >= 0 ? currentUrl : null;
    if (!current) return false;
    wx.previewImage({ urls, current });
    return true;
  },

  onPreviewPhoto(e) {
    const index = Number(e.currentTarget.dataset.index);
    const photo = this.data.photoUrls[index];
    if (photo) this.previewAt(photo.url);
  },

  // 点封面：有图就从封面开始预览，没图直接进入上传
  onHeroTap() {
    const cover = (this.data.photoUrls || []).filter((p) => p.isCover)[0];
    if (this.previewAt(cover && cover.url)) return;
    this.onUploadPhoto();
  },

  // 上传照片：进入独立上传页（选月份 + 选最多 9 张 + 上传），完成/待审后自动返回详情
  onUploadPhoto() {
    if (!getToken()) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    if (!this.data.id) return;
    const name = (this.data.cat && this.data.cat.name) || '';
    wx.navigateTo({
      url: `/pages/photo-upload/index?catId=${this.data.id}&name=${encodeURIComponent(name)}`,
    });
  },

  // 显式入口：每张照片下方的「设为封面」（用户反馈长按入口找不到）
  onSetCoverTap(e) {
    this.setCoverOf(e.currentTarget.dataset.id);
  },

  onDeletePhotoTap(e) {
    this.deletePhotoOf(e.currentTarget.dataset.id);
  },

  setCoverOf(photoId) {
    if (!photoId) return;
    const that = this;
    wx.showLoading({ title: that.data.txt.setCover, mask: true });
    callApi('setCover', { catId: that.data.id, photoId })
      .then(() => {
        wx.hideLoading();
        wx.showToast({ title: that.data.txt.setCover, icon: 'success' });
        that.loadCat();
      })
      .catch((err) => {
        wx.hideLoading();
        wx.showToast({ title: t(keyForError(err)), icon: 'none' });
      });
  },

  // 删照片不可逆，显式按钮加二次确认
  deletePhotoOf(photoId) {
    if (!photoId) return;
    const that = this;
    wx.showModal({
      title: that.data.txt.deletePhoto,
      content: that.data.txt.deletePhotoConfirm,
      confirmText: that.data.txt.confirm,
      cancelText: that.data.txt.cancel,
      success(res) {
        if (!res.confirm) return;
        callApi('deletePhoto', { catId: that.data.id, photoId })
          .then(() => {
            wx.showToast({ title: that.data.txt.deletedPhoto, icon: 'success' });
            that.loadCat();
          })
          .catch((err) => wx.showToast({ title: t(keyForError(err)), icon: 'none' }));
      },
    });
  },

  // 保留长按入口（老用户习惯），行为与新按钮一致；非管理员没有可执行操作，不弹菜单
  onPhotoLongPress(e) {
    const photoId = e.currentTarget.dataset.id;
    if (!photoId || !this.data.isAdmin) return;
    const that = this;
    const index = Number(e.currentTarget.dataset.index);
    const photo = this.data.photoUrls[index] || {};
    const items = [that.data.txt.deletePhoto];
    if (!photo.pending) items.push(that.data.txt.setCover);
    wx.showActionSheet({
      itemList: items,
      success(res) {
        if (res.tapIndex === 0) that.deletePhotoOf(photoId);
        else if (res.tapIndex === 1) that.setCoverOf(photoId);
      },
    });
  },

  async onSendComment() {
    if (this.commentSending) return; // 连点/回车重复触发时只发一次
    const content = (this.data.commentDraft || '').trim();
    if (!content) return;
    if (!getToken()) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    this.commentSending = true;
    try {
      const { comment } = await callApi('addComment', { catId: this.data.id, content });
      const newComment = {
        ...comment,
        rawNickname: comment.nickname,
        nickname: displayNickname(comment.nickname),
      };
      this.setData({
        comments: [newComment].concat(this.data.comments),
        commentDraft: '',
      });
      // 发送期间若正好有评论列表刷新，旧快照会把刚发的评论覆盖掉 → 重拉
      if (this.data.commentsLoading) this.loadComments();
    } catch (e) {
      const msg = e.code === 'MUTED' ? t('comment.muted') : t(keyForError(e));
      wx.showToast({ title: msg, icon: 'none' });
    } finally {
      this.commentSending = false;
    }
  },

  // 显式删除按钮：权限由服务端下发的 canDelete 决定
  // （admin/owner 可删任何人的评论；普通用户只对「自己的评论」收到 canDelete，别人的评论没有按钮）
  onDeleteCommentTap(e) {
    this.deleteCommentById(e.currentTarget.dataset.id);
  },

  // 保留长按入口（与按钮行为一致）
  onLongPressComment(e) {
    this.deleteCommentById(e.currentTarget.dataset.id);
  },

  deleteCommentById(id) {
    const comment = this.data.comments.filter((c) => c._id === id)[0];
    if (!comment || !comment.canDelete) return;
    wx.showModal({
      title: this.data.txt.deleteCommentTitle,
      content: this.data.txt.deleteCommentConfirm,
      confirmText: this.data.txt.confirm,
      cancelText: this.data.txt.cancel,
      success: async (res) => {
        if (!res.confirm) return;
        try {
          await callApi('deleteComment', { id });
          this.setData({ comments: this.data.comments.filter((c) => c._id !== id) });
        } catch (err) {
          wx.showToast({ title: t(keyForError(err)), icon: 'none' });
        }
      },
    });
  },
  // 下拉刷新：重新拉猫咪详情与评论
  async onPullDownRefresh() {
    try {
      await this.ensureUser();
      await this.loadCat();
      await this.loadComments();
    } finally {
      wx.stopPullDownRefresh();
    }
  },
});
