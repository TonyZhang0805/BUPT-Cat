const { t } = require('../../utils/i18n');
const { callApi, getToken } = require('../../utils/api');
const { keyForError } = require('../../utils/errors');
const { PLACEHOLDER, resolveCoverPhoto, resolveTempUrls, displayNickname } = require('../../utils/cats');
const { tagLabel } = require('../../utils/tags');
const { breedLabel } = require('../../utils/breeds');
const { relationLabel } = require('../../utils/relations');
const { preparePhoto } = require('../../utils/image');
const photoMonth = require('../../utils/photo-month');
const ROLE_ADMIN = (user) => user && (user.role === 'admin' || user.role === 'owner');
const MAX_PICK_COUNT = 9; // 微信 chooseMedia 单次最多 9 张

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
    deleteConfirm: t('detail.deleteConfirm'),
    uploadSuccess: t('photo.uploadSuccess'),
    uploadFailed: t('photo.failed'),
    tooLarge: t('photo.tooLarge'),
    takenMonth: t('photo.takenMonth'),
    takenMonthHint: t('photo.takenMonthHint'),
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
    // 上传拍摄月份：默认本月，一次上传的几张共用
    takenMonth: '',
    takenMonthLabel: '',
    currentMonth: '',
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
    const month = photoMonth.currentMonth();
    this.setData({
      id: (query && query.id) || '',
      txt: buildText(),
      takenMonth: month,
      takenMonthLabel: photoMonth.monthLabel(month),
      currentMonth: month,
    });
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
    this.setData({
      txt: buildText(),
      takenMonthLabel: photoMonth.monthLabel(this.data.takenMonth || photoMonth.currentMonth()),
    });
    const nav = this.selectComponent('#nav');
    if (nav && nav.refreshLang) nav.refreshLang();
    if (this.data.cat) this.decorate(this.data.cat);
    if (this.data.photoUrls && this.data.photoUrls.length) this.applyPhotoDisplay();
    if (this.rawRelations) this.setData({ relations: this.buildRelationCards() });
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
    try {
      const res = await callApi('getCat', { id: this.data.id });
      const cat = res.cat;
      // 服务端把 relations 作为 getCat 的顶层字段返回（不是 cat.relations）；兼容老形状
      const relations = (res && res.relations) || cat.relations || [];
      const coverPhoto = resolveCoverPhoto(cat);
      const coverFileId = coverPhoto ? coverPhoto.fileId : null;
      const allFileIds = (cat.photos || []).map((p) => p.fileId).concat(relations.map((r) => r && r.coverFileId));
      const urlMap = await resolveTempUrls(allFileIds.concat([coverFileId]));
      // 关系原始数据留一份：切语言时只重建 typeLabel，不用重新请求
      this.rawRelations = relations;
      this.relationUrlMap = urlMap;
      const photoUrls = (cat.photos || []).map((p) => ({
        photoId: p.photoId,
        url: urlMap[p.fileId] || PLACEHOLDER,
        isCover: !!coverPhoto && coverPhoto.photoId === p.photoId,
        pending: p.status !== 'approved',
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
      this.setData({ loadError: t(keyForError(e)) });
    }
  },

  // 照片墙折叠：超过 3 行时只渲染前 3 行，按钮进入按月分组的照片墙
  applyPhotoDisplay() {
    const photos = this.data.photoUrls || [];
    const isAdmin = ROLE_ADMIN(getApp().globalData.user);
    const folded = photoMonth.collapsePhotos(photos, isAdmin);
    this.setData({
      photoDisplay: folded.display,
      photoOverflow: folded.overflow,
      photoTotalLabel: photos.length ? t('gallery.total', { n: photos.length }) : '',
      expandLabel: photos.length ? t('photo.expandAll', { n: photos.length }) : '',
    });
  },

  // 上传前选拍摄月份（只到月）；一次上传的几张共用同一个值
  onTakenMonthChange(e) {
    const month = String((e.detail && e.detail.value) || '').slice(0, 7);
    if (!photoMonth.isValidMonth(month)) return;
    this.setData({
      takenMonth: month,
      takenMonthLabel: photoMonth.monthLabel(month),
    });
  },

  onOpenGallery() {
    if (!this.data.id) return;
    wx.navigateTo({ url: `/pages/gallery/index?catId=${this.data.id}` });
  },

  async loadComments() {
    if (!this.data.id) return;
    this.setData({ commentsLoading: true });
    try {
      const { comments } = await callApi('listComments', { catId: this.data.id });
      this.setData({
        comments: (comments || []).map((c) => ({ ...c, nickname: displayNickname(c.nickname) })),
        commentsLoading: false,
      });
    } catch (e) {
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
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
    }
  },

  // 收藏 / 取消收藏（F39）：未登录跳登录；以服务端返回为准，连点只应用最后一次
  onFavoriteTap() {
    const cat = this.data.cat;
    if (!cat) return;
    this.changeFavorite(cat.myFavorited ? 'unfavorite' : 'favorite');
  },

  async changeFavorite(action) {
    const cat = this.data.cat;
    if (!cat) return;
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
    } catch (e) {
      wx.showToast({ title: t(keyForError(e)), icon: 'none' });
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
            wx.showToast({ title: that.data.txt.deleteCat, icon: 'success' });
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
    const urls = (this.data.photoUrls || []).map((p) => p.url).filter(Boolean);
    if (!urls.length) return false;
    wx.previewImage({ urls, current: urls.indexOf(currentUrl) >= 0 ? currentUrl : urls[0] });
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

  onUploadPhoto() {
    if (!getToken()) {
      wx.navigateTo({ url: '/pages/login/index' });
      return;
    }
    const that = this;
    wx.chooseMedia({
      count: MAX_PICK_COUNT,
      mediaType: ['image'],
      sizeType: ['compressed'],
      success(res) {
        const files = (res.tempFiles || []).filter(Boolean).slice(0, MAX_PICK_COUNT);
        if (!files.length) return;
        that.uploadPhotos(files);
      },
    });
  },

  // 逐张「压缩 → 上传 → 登记」：串行执行，避免 9 张图并发压缩/上传把内存和弱网打爆
  async uploadPhotos(files) {
    const total = files.length;
    const takenMonth = this.data.takenMonth || photoMonth.currentMonth();
    let ok = 0;
    let fail = 0;
    let firstError = null;
    let pendingCount = 0; // 开启照片审核时，登记后是「待审」状态
    for (let i = 0; i < total; i += 1) {
      wx.showLoading({ title: `${i + 1}/${total}`, mask: true });
      try {
        const photo = await preparePhoto(files[i]);
        const up = await wx.cloud.uploadFile({
          cloudPath: `cats/${this.data.id}/${Date.now()}_${i}.jpg`,
          filePath: photo.tempFilePath,
        });
        const res = await callApi('uploadPhoto', {
          catId: this.data.id,
          fileId: up.fileID,
          size: photo.size,
          takenMonth,
        });
        if (res && res.status === 'pending') pendingCount += 1;
        ok += 1;
      } catch (err) {
        fail += 1;
        if (!firstError) firstError = err;
        console.warn('[detail] 第 ' + (i + 1) + ' 张上传失败', err);
      }
    }
    wx.hideLoading();
    if (fail === 0 && pendingCount > 0) {
      // 照片需要审核：告诉上传者「上传成功但要等审核」，而不是让他找不到照片
      wx.showToast({ title: t('photo.uploadPending', { n: pendingCount }), icon: 'none' });
    } else if (fail === 0) {
      wx.showToast({ title: this.data.txt.uploadSuccess, icon: 'success' });
    } else if (ok === 0 && firstError && firstError.msgKey) {
      // 全部失败时优先给出具体原因（如拍摄月份非法），而不是笼统的「上传失败」
      wx.showToast({ title: t(keyForError(firstError)), icon: 'none' });
    } else {
      wx.showToast({ title: t('photo.uploadPartial', { ok, fail }), icon: 'none' });
    }
    if (ok > 0) this.loadCat();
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
      const newComment = { ...comment, nickname: displayNickname(comment.nickname) };
      this.setData({
        comments: [newComment].concat(this.data.comments),
        commentDraft: '',
      });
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
