const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const app = express();
const port = Number(process.env.PORT || 8080);
const apiPrefix = '/api/v1';
const jwtSecret = process.env.JWT_SECRET || 'devbox-jwt-secret';
const jwtExpiresInSeconds = 7200;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const errorCodes = {
  BAD_REQUEST: 40001,
  UNAUTHORIZED: 40101,
  FORBIDDEN: 40301,
  NOT_FOUND: 40401,
  CONFLICT: 40901,
  SERVER_ERROR: 50000,
};

app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  return next();
});

function ok(res, data = null, message = 'ok') {
  return res.json({
    code: 0,
    message,
    data,
  });
}

function fail(res, code, message, status = 400) {
  return res.status(status).json({
    code,
    message,
    data: null,
  });
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function isMainlandPhone(value) {
  return /^1\d{10}$/.test(value);
}

function isValidId(value) {
  return Number.isInteger(value) && value > 0;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      uid: user.id,
      username: user.username,
      phone: user.phone,
    },
    jwtSecret,
    { expiresIn: jwtExpiresInSeconds }
  );
}

function authRequired(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return fail(res, errorCodes.UNAUTHORIZED, '未登录或登录已过期', 401);
  }
  try {
    const payload = jwt.verify(token, jwtSecret);
    req.user = {
      id: Number(payload.uid),
      username: payload.username,
      phone: payload.phone,
    };
    return next();
  } catch (err) {
    return fail(res, errorCodes.UNAUTHORIZED, '未登录或登录已过期', 401);
  }
}

async function initDatabase() {
  const client = await pool.connect();
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(20) NOT NULL UNIQUE,
        phone VARCHAR(20) NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS memos (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title VARCHAR(40) NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  } finally {
    client.release();
  }
}

app.post(`${apiPrefix}/auth/register`, async (req, res) => {
  const username = normalizeText(req.body?.username);
  const phone = normalizeText(req.body?.phone);
  const password = req.body?.password || '';
  const confirmPassword = req.body?.confirmPassword || '';
  const agreeProtocol = req.body?.agreeProtocol;

  if (username.length < 2 || username.length > 20) {
    return fail(res, errorCodes.BAD_REQUEST, '用户名长度需为2~20个字符');
  }
  if (!isMainlandPhone(phone)) {
    return fail(res, errorCodes.BAD_REQUEST, '手机号格式不正确');
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 20) {
    return fail(res, errorCodes.BAD_REQUEST, '密码长度需为8~20个字符');
  }
  if (password !== confirmPassword) {
    return fail(res, errorCodes.BAD_REQUEST, '两次输入密码不一致');
  }
  if (agreeProtocol !== true) {
    return fail(res, errorCodes.BAD_REQUEST, '请先同意用户协议');
  }

  try {
    const passwordHash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO users (username, phone, password_hash)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [username, phone, passwordHash]
    );
    return ok(res, { userId: result.rows[0].id }, '注册成功');
  } catch (err) {
    if (err && err.code === '23505') {
      return fail(res, errorCodes.CONFLICT, '用户名或手机号已存在', 409);
    }
    return fail(res, errorCodes.SERVER_ERROR, '服务端异常', 500);
  }
});

app.post(`${apiPrefix}/auth/login`, async (req, res) => {
  const account = normalizeText(req.body?.account);
  const password = req.body?.password || '';

  if (!account || typeof password !== 'string' || !password) {
    return fail(res, errorCodes.BAD_REQUEST, '账号或密码不能为空');
  }

  try {
    const result = await pool.query(
      `SELECT id, username, phone, password_hash
       FROM users
       WHERE username = $1 OR phone = $1
       LIMIT 1`,
      [account]
    );
    const user = result.rows[0];
    if (!user) {
      return fail(res, errorCodes.UNAUTHORIZED, '账号或密码错误', 401);
    }
    const matched = await bcrypt.compare(password, user.password_hash);
    if (!matched) {
      return fail(res, errorCodes.UNAUTHORIZED, '账号或密码错误', 401);
    }
    const accessToken = signAccessToken(user);
    return ok(
      res,
      {
        accessToken,
        expiresIn: jwtExpiresInSeconds,
        user: {
          id: user.id,
          username: user.username,
          phone: user.phone,
        },
      },
      '登录成功'
    );
  } catch (err) {
    return fail(res, errorCodes.SERVER_ERROR, '服务端异常', 500);
  }
});

app.post(`${apiPrefix}/auth/logout`, authRequired, async (req, res) => {
  return ok(res, null, '退出成功');
});

app.get(`${apiPrefix}/memos`, authRequired, async (req, res) => {
  const page = Math.max(Number.parseInt(req.query.page, 10) || 1, 1);
  const rawPageSize = Number.parseInt(req.query.pageSize, 10) || 20;
  const pageSize = Math.min(Math.max(rawPageSize, 1), 100);
  const keyword = normalizeText(req.query.keyword);
  const offset = (page - 1) * pageSize;

  try {
    const whereSql = keyword ? 'WHERE user_id = $1 AND (title ILIKE $2 OR content ILIKE $2)' : 'WHERE user_id = $1';
    const params = keyword ? [req.user.id, `%${keyword}%`] : [req.user.id];
    const countSql = `SELECT COUNT(*)::INTEGER AS total FROM memos ${whereSql}`;
    const listSql = `
      SELECT id, title, content,
             created_at AS "createdAt",
             updated_at AS "updatedAt"
      FROM memos
      ${whereSql}
      ORDER BY updated_at DESC
      LIMIT ${pageSize} OFFSET ${offset}
    `;

    const [countResult, listResult] = await Promise.all([
      pool.query(countSql, params),
      pool.query(listSql, params),
    ]);

    return ok(res, {
      list: listResult.rows,
      page,
      pageSize,
      total: countResult.rows[0].total,
    });
  } catch (err) {
    return fail(res, errorCodes.SERVER_ERROR, '服务端异常', 500);
  }
});

app.get(`${apiPrefix}/memos/:id`, authRequired, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!isValidId(id)) {
    return fail(res, errorCodes.BAD_REQUEST, '备忘录ID不合法');
  }
  try {
    const result = await pool.query(
      `SELECT id, title, content,
              created_at AS "createdAt",
              updated_at AS "updatedAt"
       FROM memos
       WHERE id = $1 AND user_id = $2
       LIMIT 1`,
      [id, req.user.id]
    );
    if (!result.rows[0]) {
      return fail(res, errorCodes.NOT_FOUND, '资源不存在', 404);
    }
    return ok(res, result.rows[0]);
  } catch (err) {
    return fail(res, errorCodes.SERVER_ERROR, '服务端异常', 500);
  }
});

app.post(`${apiPrefix}/memos`, authRequired, async (req, res) => {
  const title = normalizeText(req.body?.title);
  const content = normalizeText(req.body?.content);

  if (title.length < 1 || title.length > 40) {
    return fail(res, errorCodes.BAD_REQUEST, '标题长度需为1~40个字符');
  }
  if (content.length < 1 || content.length > 10000) {
    return fail(res, errorCodes.BAD_REQUEST, '内容长度需为1~10000个字符');
  }
  try {
    const result = await pool.query(
      `INSERT INTO memos (user_id, title, content)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [req.user.id, title, content]
    );
    return ok(res, { id: result.rows[0].id }, '创建成功');
  } catch (err) {
    return fail(res, errorCodes.SERVER_ERROR, '服务端异常', 500);
  }
});

app.put(`${apiPrefix}/memos/:id`, authRequired, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  const title = normalizeText(req.body?.title);
  const content = normalizeText(req.body?.content);

  if (!isValidId(id)) {
    return fail(res, errorCodes.BAD_REQUEST, '备忘录ID不合法');
  }
  if (title.length < 1 || title.length > 40) {
    return fail(res, errorCodes.BAD_REQUEST, '标题长度需为1~40个字符');
  }
  if (content.length < 1 || content.length > 10000) {
    return fail(res, errorCodes.BAD_REQUEST, '内容长度需为1~10000个字符');
  }

  try {
    const result = await pool.query(
      `UPDATE memos
       SET title = $1, content = $2, updated_at = NOW()
       WHERE id = $3 AND user_id = $4`,
      [title, content, id, req.user.id]
    );
    if (result.rowCount === 0) {
      return fail(res, errorCodes.NOT_FOUND, '资源不存在', 404);
    }
    return ok(res, null, '更新成功');
  } catch (err) {
    return fail(res, errorCodes.SERVER_ERROR, '服务端异常', 500);
  }
});

app.delete(`${apiPrefix}/memos/:id`, authRequired, async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!isValidId(id)) {
    return fail(res, errorCodes.BAD_REQUEST, '备忘录ID不合法');
  }
  try {
    const result = await pool.query(
      `DELETE FROM memos WHERE id = $1 AND user_id = $2`,
      [id, req.user.id]
    );
    if (result.rowCount === 0) {
      return fail(res, errorCodes.NOT_FOUND, '资源不存在', 404);
    }
    return ok(res, null, '删除成功');
  } catch (err) {
    return fail(res, errorCodes.SERVER_ERROR, '服务端异常', 500);
  }
});

app.use((req, res) => {
  return fail(res, errorCodes.NOT_FOUND, '资源不存在', 404);
});

async function bootstrap() {
  try {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL is required');
    }
    await initDatabase();
    app.listen(port, '0.0.0.0', () => {
      console.log(`Server running at http://0.0.0.0:${port}/`);
    });
  } catch (err) {
    console.error(err.message || err);
    process.exit(1);
  }
}

bootstrap();
