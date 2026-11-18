'use strict';

// 云存储文件清理：删除照片/提交后调用。失败不阻塞数据库删除。
//
// 安全（v2.13.3，服务端审计 F1）：删除前必须确认文件「已没有猫照片引用」。
// 以前只校验 fileId 属于本环境云存储，任意登录用户可以把公开接口拿到的他人
// fileId 登记进自己的待审提交，再撤回/替换触发 deleteFile，导致他人的照片文件
// 被不可逆删除。现在删除前扫描 cats 集合（排除 deleted:true 的软删文档），
// 仍被任何照片引用的文件一律跳过；扫描失败时 fail-closed（宁可不删，不能误删）。
//
// 云存储 deleteFile 单次最多 50 个，这里分批。

const { fetchAll } = require('./db-util');

const CATS = 'cats';

// 仍被 cats.photos[].fileId 引用的文件集合。只返回入参里命中的那些。
async function referencedFileIds(db, fileIds) {
  const wanted = new Set(
    (fileIds || []).filter((id) => typeof id === 'string' && id.startsWith('cloud://'))
  );
  const referenced = new Set();
  if (!wanted.size) return referenced;
  const cats = await fetchAll(db, CATS, {}, { pageSize: 100, maxPages: 200 });
  cats.forEach((cat) => {
    // 软删文档上的照片已经不会被任何页面读取，不应阻止文件清理
    if (!cat || cat.deleted === true) return;
    (cat.photos || []).forEach((photo) => {
      const fileId = photo && photo.fileId;
      if (fileId && wanted.has(fileId)) referenced.add(fileId);
    });
  });
  return referenced;
}

// 删除「已无引用」的云文件；db 不可用/扫描失败时一个都不删（fail-closed）。
async function deleteCloudFiles(db, cloud, fileIds) {
  const list = (fileIds || []).filter((id) => typeof id === 'string' && id.startsWith('cloud://'));
  const uniq = Array.from(new Set(list));
  if (!uniq.length || !cloud || typeof cloud.deleteFile !== 'function') return;
  if (!db || typeof db.collection !== 'function') return;

  let referenced;
  try {
    referenced = await referencedFileIds(db, uniq);
  } catch (e) {
    /* 无法确认引用关系：宁可不删，避免误删他人的照片文件 */
    return;
  }
  const removable = uniq.filter((fileId) => !referenced.has(fileId));
  for (let i = 0; i < removable.length; i += 50) {
    try {
      await cloud.deleteFile({ fileList: removable.slice(i, i + 50) });
    } catch (e) {
      /* 云存储删除失败不影响业务 */
    }
  }
}

module.exports = { deleteCloudFiles, referencedFileIds };
