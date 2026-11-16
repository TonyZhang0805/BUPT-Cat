const test = require('node:test');
const assert = require('node:assert');
const {
  hashPassword,
  randomSalt,
  randomToken,
  validateUsername,
  validatePassword,
  projectUser,
  DEFAULT_NICKNAME_PREFIX,
} = require('../lib/auth-util');

test('hashPassword 同样的 salt+密码 结果稳定', () => {
  const a = hashPassword('secret123', 'abcd');
  const b = hashPassword('secret123', 'abcd');
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{64}$/);
});

test('hashPassword 不同 salt 得到不同结果', () => {
  assert.notEqual(hashPassword('secret123', 'abcd'), hashPassword('secret123', 'abce'));
});

test('randomSalt / randomToken 长度与随机性', () => {
  const s1 = randomSalt();
  const s2 = randomSalt();
  assert.match(s1, /^[0-9a-f]{16}$/);
  assert.notEqual(s1, s2);
  assert.match(randomToken(), /^[0-9a-f]{32}$/);
});

test('validateUsername：合法账号通过并小写化', () => {
  assert.equal(validateUsername('  Tony_01 '), 'tony_01');
});

test('validateUsername：太短 / 太长 / 非法字符 / 非字符串 都返回 null', () => {
  assert.equal(validateUsername('ab'), null);
  assert.equal(validateUsername('a'.repeat(21)), null);
  assert.equal(validateUsername('a b'), null);
  assert.equal(validateUsername('中文名'), null);
  assert.equal(validateUsername(null), null);
  assert.equal(validateUsername(123), null);
});

test('validatePassword：至少 6 位', () => {
  assert.equal(validatePassword('123456'), '123456');
  assert.equal(validatePassword('12345'), null);
  assert.equal(validatePassword(null), null);
});

test('projectUser 不泄露密码 / salt / token / openid', () => {
  const user = {
    _id: 'u1',
    openid: 'o-secret',
    username: 'tony',
    passwordHash: 'hash',
    salt: 'salt',
    nickname: 'Tony',
    nicknameSet: true,
    avatarUrl: 'http://a',
    role: 'admin',
    mutedUntil: null,
    contact: { wechatOn: true, wechat: 'wx', phoneOn: false, phone: '' },
    sessionToken: 'token-secret',
    createdAt: 1,
  };
  const out = projectUser(user);
  assert.equal(out._id, 'u1');
  assert.equal(out.role, 'admin');
  assert.equal(out.nickname, 'Tony');
  assert.equal(out.hasWechat, true);
  for (const secret of ['openid', 'passwordHash', 'salt', 'sessionToken']) {
    assert.equal(secret in out, false, `${secret} 不应出现在返回体`);
  }
});

test('projectUser：没绑微信时 hasWechat=false；未设昵称时给出默认昵称前缀', () => {
  const out = projectUser({ _id: 'u2', openid: null, nickname: null, role: 'user', nicknameSet: false });
  assert.equal(out.hasWechat, false);
  assert.ok(out.nickname.startsWith(DEFAULT_NICKNAME_PREFIX));
});
