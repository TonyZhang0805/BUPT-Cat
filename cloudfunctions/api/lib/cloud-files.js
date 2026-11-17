'use strict';

// 云存储文件清理：删除照片/提交后调用。失败不阻塞数据库删除（孤儿文件有专门清理任务）。
// 云存储 deleteFile 单次最多 50 个，这里分批。
async function deleteCloudFiles(cloud, fileIds) {
  const list = (fileIds || []).filter((id) => typeof id === 'string' && id.startsWith('cloud://'));
  if (!list.length || !cloud || typeof cloud.deleteFile !== 'function') return;
  for (let i = 0; i < list.length; i += 50) {
    try {
      await cloud.deleteFile({ fileList: list.slice(i, i + 50) });
    } catch (e) {
      /* 云存储删除失败不影响业务 */
    }
  }
}

module.exports = { deleteCloudFiles };
