'use strict';

// 「我的提交」编辑页照片删除的 handler 接线测试（owner 2026-11-18 修复）：
// 换图预览后点「移除」，页面 data 必须回到空槽并显示「+ 选择照片」。
// 这里用 Page 配置 + 最小 wx/getApp stub 直接调页面 handler，防止纯函数测试覆盖不到接线。
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const PAGE_PATH = path.resolve(__dirname, '../../../miniprogram/pages/submit/index.js');
const photoMonth = require('../../../miniprogram/utils/photo-month');
const i18n = require('../../../miniprogram/utils/i18n');

const P1 = { photoId: 'p1', url: 'url-1', monthLabel: '2025年3月' };

function loadPage() {
  let config = null;
  const deletedFiles = [];
  const toasts = [];
  global.Page = (pageConfig) => {
    config = pageConfig;
  };
  const app = { globalData: { lang: 'zh-Hans', user: { role: 'user' } } };
  global.getApp = () => app;
  global.wx = {
    getStorageSync: () => 'zh-Hans',
    getAppBaseInfo: () => ({ language: 'zh-Hans' }),
    cloud: {
      deleteFile: (opts) => {
        deletedFiles.push(...((opts && opts.fileList) || []));
        return Promise.resolve({});
      },
      uploadFile: () => new Promise(() => {}),
      getTempFileURL: async ({ fileList }) => ({
        fileList: (fileList || []).map((fileID) => ({
          fileID,
          status: 0,
          tempFileURL: `https://tmp/${fileID.split('/').pop()}`,
        })),
      }),
      callFunction: async () => ({ result: { ok: false, code: 'NOT_FOUND', msgKey: 'err.NOT_FOUND' } }),
    },
    showToast: (opts) => toasts.push((opts && opts.title) || ''),
    showLoading: () => {},
    hideLoading: () => {},
    stopPullDownRefresh: () => {},
    chooseMedia: () => {},
    navigateBack: () => {},
    showModal: (opts) => {
      if (opts && opts.success) opts.success({ confirm: false });
    },
  };
  delete require.cache[require.resolve(PAGE_PATH)];
  require(PAGE_PATH);
  assert.ok(config, '页面模块应调用 Page()');
  return { config, deletedFiles, toasts };
}

function makePage(config) {
  const page = Object.assign({}, config);
  page.data = JSON.parse(JSON.stringify(config.data));
  page.setData = function setData(patch) {
    Object.keys(patch).forEach((key) => {
      this.data[key] = patch[key];
    });
  };
  page.selectComponent = () => null;
  return page;
}

// 复现 owner 报告的操作序列：
// 待审提交有原图 p1（拍摄月份 2025-03）→ 点原图选新图（replacePhotoId=p1）
// → 后台上传已完成（photoUploadResult 有 fileId）→ 点「移除」。
function replacedThenRemovedPage(config, deletedFiles) {
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.isEdit = true;
  page.data.existingPhotos = [P1];
  page.data.photoPreview = 'tmp-new';
  page.data.photoTempFile = { tempFilePath: 'tmp-new', size: 1000 };
  page.data.replacePhotoId = 'p1';
  page.data.photoTakenMonth = '2025-03';
  page.data.photoTakenMonthLabel = photoMonth.monthLabel('2025-03');
  page.refreshPhotoSlot();
  page.photoUploadResult = { fileId: 'cloud://fake/old.jpg' };
  page.photoUploadToken = 2;
  page.onRemovePhoto();
  return page;
}

test('onRemovePhoto：换图后移除 → 原图和新图都没了，露出添加入口，月份回到本月', () => {
  const { config, deletedFiles } = loadPage();
  const page = replacedThenRemovedPage(config, deletedFiles);

  assert.deepEqual(page.data.existingPhotos, [], '被替换的原图不能重新露出');
  assert.equal(page.data.photoPreview, '');
  assert.equal(page.data.photoTempFile, null);
  assert.equal(page.data.replacePhotoId, '');
  assert.equal(page.data.photoSlot.showExisting, false);
  assert.equal(page.data.photoSlot.showPreview, false);
  assert.equal(page.data.photoSlot.canAdd, true, '移除后应出现「+ 选择照片」入口');
  assert.equal(page.data.photoSlot.showMonth, true);
  assert.equal(page.data.photoTakenMonth, photoMonth.currentMonth(), '旧照片月份不能留给下一张新图');
  assert.deepEqual(deletedFiles, ['cloud://fake/old.jpg'], '未提交的新图文件要清理，避免云存储残留');
  assert.equal(page.photoUploadResult, null);
});

test('onRemoveExistingPhoto：点原图右上角 × → 删掉原图并出现添加入口（原有行为不回退）', () => {
  const { config, deletedFiles } = loadPage();
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.existingPhotos = [P1];
  page.data.photoTakenMonth = '2025-03';
  page.refreshPhotoSlot();
  page.onRemoveExistingPhoto({ currentTarget: { dataset: { id: 'p1' } } });

  assert.deepEqual(page.data.existingPhotos, []);
  assert.equal(page.data.photoSlot.canAdd, true);
  assert.equal(page.data.photoTakenMonth, photoMonth.currentMonth());
  assert.deepEqual(deletedFiles, [], '没有未提交的新图时不需要删云文件');
});

test('onRemoveExistingPhoto：历史 2 张照片删 1 张 → 保留另 1 张，不显示添加入口', () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.existingPhotos = [P1, { photoId: 'p2', url: 'url-2' }];
  page.refreshPhotoSlot();
  page.onRemoveExistingPhoto({ currentTarget: { dataset: { id: 'p1' } } });

  assert.deepEqual(page.data.existingPhotos.map((photo) => photo.photoId), ['p2']);
  assert.equal(page.data.photoSlot.showExisting, true);
  assert.equal(page.data.photoSlot.canAdd, false);
});

test('onRemovePhoto：新建猫流程移除新图 → 空槽，但不重置用户已选的拍摄月份', () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.data.isMySubmission = false;
  page.data.photoPreview = 'tmp-new';
  page.data.photoTempFile = { tempFilePath: 'tmp-new', size: 1000 };
  page.data.photoTakenMonth = '2025-03';
  page.refreshPhotoSlot();
  page.onRemovePhoto();

  assert.equal(page.data.photoPreview, '');
  assert.equal(page.data.photoSlot.canAdd, true);
  assert.equal(page.data.photoTakenMonth, '2025-03', '新建流程保留用户手动选的月份');
});

test('onRemovePhoto：没有预览时安全返回，不会误删原图', () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.existingPhotos = [P1];
  page.refreshPhotoSlot();
  page.onRemovePhoto();

  assert.deepEqual(page.data.existingPhotos, [P1]);
  assert.equal(page.data.photoSlot.showExisting, true);
});


test('onPullDownRefresh：我的提交编辑走 getMySubmission，不会误调 getCat', async () => {
  const { config } = loadPage();
  const page = makePage(config);
  const calls = [];
  page.data.isMySubmission = true;
  page.editId = 'c-pending';
  page.loadMySubmissionForEdit = async () => calls.push('mine');
  page.loadForEdit = async () => calls.push('cat');
  await page.onPullDownRefresh();
  assert.deepEqual(calls, ['mine']);
});

test('onPullDownRefresh：管理员编辑已通过档案仍走 loadForEdit', async () => {
  const { config } = loadPage();
  const page = makePage(config);
  const calls = [];
  page.data.isMySubmission = false;
  page.editId = 'c-approved';
  page.loadMySubmissionForEdit = async () => calls.push('mine');
  page.loadForEdit = async () => calls.push('cat');
  await page.onPullDownRefresh();
  assert.deepEqual(calls, ['cat']);
});


test('refreshLang：切语言后原照片的拍摄月份文案跟着变', () => {
  const { config } = loadPage();
  i18n.setLang('zh-Hans');
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.existingPhotos = [
    { photoId: 'p1', url: 'u1', takenMonth: '2025-03', monthLabel: '旧文案' },
  ];
  page.refreshLang();
  assert.equal(page.data.existingPhotos[0].monthLabel, '2025年3月');
  i18n.setLang('en');
  page.refreshLang();
  assert.equal(page.data.existingPhotos[0].monthLabel, '2025-3');
  i18n.setLang('zh-Hans');
});


test('加载中禁止选图/更换/移除，避免选中的新图被加载结果覆盖成非法组合', () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.mySubmissionLoading = true;
  page.data.existingPhotos = [P1];
  page.refreshPhotoSlot();
  let chooseCalls = 0;
  global.wx.chooseMedia = () => {
    chooseCalls += 1;
  };

  page.onChooseSubmitPhoto();
  page.onReplaceExistingPhoto({ currentTarget: { dataset: { id: 'p1' } } });
  page.onRemovePhoto();
  page.onRemoveExistingPhoto({ currentTarget: { dataset: { id: 'p1' } } });

  assert.equal(chooseCalls, 0, '加载中不能打开选图');
  assert.deepEqual(page.data.existingPhotos, [P1], '加载中不能改照片槽位');
});

test('onSubmit：我的提交加载中/加载失败/不可编辑时直接拦截，不发请求', () => {
  const { config, toasts } = loadPage();
  i18n.setLang('zh-Hans');

  const loading = makePage(config);
  loading.data.isEdit = true;
  loading.data.isMySubmission = true;
  loading.data.mySubmissionLoading = true;
  loading.onSubmit();

  const failed = makePage(config);
  failed.data.isEdit = true;
  failed.data.isMySubmission = true;
  failed.data.mySubmissionLoadError = '加载失败';
  failed.onSubmit();

  const notEditable = makePage(config);
  notEditable.data.isEdit = true;
  notEditable.data.isMySubmission = true;
  notEditable.data.canEditSubmission = false;
  notEditable.onSubmit();

  assert.equal(toasts[0], '加载中…');
  assert.equal(toasts[1], '加载失败');
  assert.equal(toasts[2], '该提交当前不可编辑');
});

test('onUnload：未提交且非提交中清理已上传文件；提交中/已提交不删', () => {
  const { config, deletedFiles } = loadPage();

  const idle = makePage(config);
  idle.photoUploadResult = { fileId: 'cloud://fake/idle.jpg' };
  idle.photoSubmitted = false;
  idle.data.busy = false;
  idle.onUnload();
  assert.deepEqual(deletedFiles, ['cloud://fake/idle.jpg']);

  const submitting = makePage(config);
  submitting.photoUploadResult = { fileId: 'cloud://fake/submitting.jpg' };
  submitting.data.busy = true;
  submitting.onUnload();
  assert.deepEqual(deletedFiles, ['cloud://fake/idle.jpg'], '提交中不能删正在引用的文件');

  const submitted = makePage(config);
  submitted.photoUploadResult = { fileId: 'cloud://fake/submitted.jpg' };
  submitted.photoSubmitted = true;
  submitted.onUnload();
  assert.deepEqual(deletedFiles, ['cloud://fake/idle.jpg'], '已提交的文件不能删');
});

test('startPhotoUpload：进入上传阶段时文案同步变成「正在上传照片…」', async () => {
  const { config } = loadPage();
  i18n.setLang('zh-Hans');
  let resolveUpload;
  global.wx.cloud.uploadFile = () =>
    new Promise((resolve) => {
      resolveUpload = resolve;
    });
  const page = makePage(config);
  page.startPhotoUpload({ tempFilePath: '/tmp/x.jpg', size: 1000 });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(page.data.photoUploadStatus, 'uploading');
  assert.equal(page.data.photoUploadStatusText, '正在上传照片…');
  resolveUpload({ fileID: 'cloud://fake/ok.jpg' });
  await page.photoUploadTask;
});

test('retryLoadMySubmission：置回加载态并重新请求', () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.data.isEdit = true;
  page.data.isMySubmission = true;
  let calls = 0;
  page.loadMySubmissionForEdit = async () => {
    calls += 1;
  };
  page.data.mySubmissionLoadError = '网络错误';
  page.retryLoadMySubmission();
  assert.equal(page.data.mySubmissionLoading, true);
  assert.equal(page.data.mySubmissionLoadError, '');
  assert.equal(calls, 1);
});


test('onSubmit：我的提交带回 photosVersion；服务端 VALIDATION 失败时清理已上传候选文件', async () => {
  const { config, deletedFiles } = loadPage();
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.isEdit = true;
  page.data.canEditSubmission = true;
  page.data.existingPhotos = [P1];
  page.data.photoPreview = 'tmp-new';
  page.data.photoTempFile = { tempFilePath: 'tmp-new', size: 1000 };
  page.data.replacePhotoId = 'p1';
  page.data.photoTakenMonth = '2026-11';
  page.photosVersion = 7;
  page.photoUploadResult = { fileId: 'cloud://fake/candidate.jpg' };
  page.photoUploadToken = 3;

  let captured = null;
  global.wx.cloud.callFunction = async (options) => {
    captured = options;
    return { result: { ok: false, code: 'VALIDATION', msgKey: 'err.photo.invalidParams' } };
  };
  const { showToast } = global.wx;
  global.wx.showToast = showToast;

  await page.onSubmit();

  assert.ok(captured, '应该发起 updateMySubmission');
  assert.equal(captured.data.payload.photosVersion, 7, '重新提交要带上加载时的照片版本');
  assert.deepEqual(deletedFiles, ['cloud://fake/candidate.jpg'], '明确被拒的新图文件要清理');
  assert.equal(page.photoUploadResult, null);
  assert.equal(page.data.photoPreview, 'tmp-new', '本地预览保留，重试时可以重新上传');
});


// ---------- 复查修复：刷新/版本/结果不确定 ----------

function okApi(data) {
  return { result: { ok: true, data } };
}

function mySubmissionPayload(extra) {
  return Object.assign(
    {
      __type: 'new',
      type: 'new',
      status: 'pending',
      canEdit: true,
      canDelete: true,
      photosVersion: 4,
      cat: {
        _id: 'c1',
        name: '团子',
        campus: 'xitucheng',
        sex: 'female',
        photos: [
          { photoId: 'p1', fileId: 'cloud://env/p1.jpg', status: 'pending', takenMonth: '2025-03' },
        ],
      },
      relations: [],
    },
    extra || {}
  );
}

test('下拉刷新/重新加载：清掉换图预览，槽位回到服务端快照（不再出现原图+新图非法组合）', async () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.editId = 'c1';
  page.data.isMySubmission = true;
  page.data.isEdit = true;
  page.data.existingPhotos = [P1];
  page.data.photoPreview = 'tmp-new';
  page.data.photoTempFile = { tempFilePath: 'tmp-new', size: 1000 };
  page.data.replacePhotoId = 'p1';
  page.data.photoTakenMonth = '2025-03';
  page.photoUploadResult = { fileId: 'cloud://fake/candidate.jpg' };
  nodeSetCallFunction(async (options) => {
    assert.equal(options.data.action, 'getMySubmission');
    return okApi(mySubmissionPayload());
  });

  await page.loadMySubmissionForEdit();

  assert.deepEqual(page.data.existingPhotos.map((p) => p.photoId), ['p1']);
  assert.equal(page.data.photoPreview, '');
  assert.equal(page.data.photoTempFile, null);
  assert.equal(page.data.replacePhotoId, '', '刷新后必须清掉替换目标，避免提交 replaceOnly');
  assert.equal(page.photosVersion, 4);
  assert.equal(page.data.photoSlot.showExisting, true);
  assert.equal(page.data.mySubmissionLoading, false);
});

test('加载失败：管理员编辑档案也进入错误态并隐藏表单（防止空表单提交清空档案）', async () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.editId = 'c1';
  page.data.isMySubmission = false;
  page.data.isEdit = true;
  nodeSetCallFunction(async () => ({
    result: { ok: false, code: 'NOT_FOUND', msgKey: 'err.cat.notFound' },
  }));
  await page.loadForEdit();
  assert.equal(page.data.mySubmissionLoading, false);
  assert.equal(page.data.mySubmissionLoadError, '猫咪不存在');
});

test('onSubmit：管理员编辑页加载失败时拦截提交，不发 updateCat', async () => {
  const { config, toasts } = loadPage();
  const page = makePage(config);
  page.editId = 'c1';
  page.data.isEdit = true;
  page.data.isMySubmission = false;
  page.data.mySubmissionLoadError = '猫咪不存在';
  let called = false;
  nodeSetCallFunction(async () => {
    called = true;
    return okApi({});
  });
  await page.onSubmit();
  assert.equal(called, false);
  assert.equal(toasts[toasts.length - 1], '猫咪不存在');
});

test('提交结果不确定（网络错误）后退出页面：不能删除可能已落库的候选文件', async () => {
  const { config, deletedFiles } = loadPage();
  const page = makePage(config);
  page.data.isMySubmission = true;
  page.data.isEdit = true;
  page.data.canEditSubmission = true;
  page.data.existingPhotos = [P1];
  page.data.photoPreview = 'tmp-new';
  page.data.photoTempFile = { tempFilePath: 'tmp-new', size: 1000 };
  page.data.replacePhotoId = 'p1';
  page.data.photoTakenMonth = '2026-11';
  page.photoUploadResult = { fileId: 'cloud://fake/maybe-committed.jpg' };
  page.photosVersion = 7;
  nodeSetCallFunction(async () => {
    throw new Error('network down');
  });

  await page.onSubmit();
  assert.equal(page.photoUncertain, true);
  page.onUnload();
  assert.deepEqual(deletedFiles, [], '结果不确定时不能删候选文件');
});

test('stale 冲突：自动刷新照片版本/快照，且不误删候选文件', async () => {
  const { config, deletedFiles } = loadPage();
  const page = makePage(config);
  page.editId = 'c1';
  page.data.isMySubmission = true;
  page.data.isEdit = true;
  page.data.canEditSubmission = true;
  page.data.existingPhotos = [P1];
  page.data.photoPreview = 'tmp-new';
  page.data.photoTempFile = { tempFilePath: 'tmp-new', size: 1000 };
  page.data.photoTakenMonth = '2026-11';
  page.photoUploadResult = { fileId: 'cloud://fake/maybe-committed.jpg' };
  page.photosVersion = 3;
  let refreshed = 0;
  nodeSetCallFunction(async (options) => {
    if (options.data.action === 'updateMySubmission') {
      return { result: { ok: false, code: 'CONFLICT', msgKey: 'err.photo.stale' } };
    }
    if (options.data.action === 'getMySubmission') {
      refreshed += 1;
      return okApi(mySubmissionPayload({ photosVersion: 5 }));
    }
    return okApi({});
  });

  await page.onSubmit();
  assert.equal(refreshed, 1, 'stale 后应自动重新拉照片快照');
  assert.equal(page.photosVersion, 5);
  assert.equal(page.data.photoPreview, '');
  assert.deepEqual(deletedFiles, [], '候选文件可能已落库，不能删');
});

test('relations 弹层切校区：旧请求后到不能覆盖新校区列表', async () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.data.form.campusIndex = 0;
  page.data.relCampus = 'form';
  let resolveOld;
  let calls = 0;
  nodeSetCallFunction((options) => {
    calls += 1;
    if (calls === 1) {
      return new Promise((resolve) => {
        resolveOld = resolve;
      });
    }
    return Promise.resolve(okApi({ cats: [{ _id: 'all-1', name: '全部猫', campus: 'shahe' }] }));
  });
  const oldTask = page.loadRelationOptions();
  page.data.relCampus = 'all';
  page.setData({ relSelectedCatId: '' });
  await page.loadRelationOptions();
  resolveOld(okApi({ cats: [{ _id: 'xitu-1', name: '西土城猫', campus: 'xitucheng' }] }));
  await oldTask;
  assert.deepEqual(page.data.relOptions.map((opt) => opt._id), ['all-1'], '旧请求不能覆盖新校区列表');
});

function nodeSetCallFunction(fn) {
  global.wx.cloud.callFunction = fn;
}


test('下拉刷新：编辑页有未保存修改时先确认；取消则不重新加载', async () => {
  const { config } = loadPage();
  const page = makePage(config);
  page.editId = 'c1';
  page.data.isMySubmission = true;
  page.formSnapshot = page.makeFormSnapshot();
  page.data.form = { ...page.data.form, name: '用户刚改的新名字' };
  let loadCalls = 0;
  page.loadMySubmissionForEdit = async () => {
    loadCalls += 1;
  };
  let modalCalls = 0;
  global.wx.showModal = (opts) => {
    modalCalls += 1;
    if (opts && opts.success) opts.success({ confirm: false });
  };
  await page.onPullDownRefresh();
  assert.equal(modalCalls, 1, '有未保存修改应弹确认');
  assert.equal(loadCalls, 0, '取消后不能丢修改');

  global.wx.showModal = (opts) => {
    if (opts && opts.success) opts.success({ confirm: true });
  };
  await page.onPullDownRefresh();
  assert.equal(loadCalls, 1, '确认后才重新加载');
});
