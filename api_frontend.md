# 备忘录后端接口对接文档（前端联调用）

## 1. 基础信息

- 服务地址（开发）：`https://mrdrqunsftoz.sealosbja.site`
- 接口前缀：`/api/v1`
- 完整示例：`https://mrdrqunsftoz.sealosbja.site/api/v1/auth/login`
- 数据格式：`Content-Type: application/json`

## 2. 统一响应格式

### 2.1 成功响应

```json
{
  "code": 0,
  "message": "ok",
  "data": {}
}
```

### 2.2 失败响应

```json
{
  "code": 40001,
  "message": "参数错误",
  "data": null
}
```

### 2.3 错误码约定

| code | 含义 |
|---|---|
| 40001 | 参数错误 |
| 40101 | 未登录或 Token 失效 |
| 40301 | 无权限（当前版本预留） |
| 40401 | 资源不存在 |
| 40901 | 资源冲突（如用户名/手机号重复） |
| 50000 | 服务端异常 |

## 3. 认证方式

- 登录成功后返回 `accessToken`
- 需要登录的接口在请求头中传：

```http
Authorization: Bearer <accessToken>
```

## 4. 字段与业务规则

- `username`：2~20 字符，唯一
- `phone`：手机号格式 `^1\\d{10}$`，唯一
- `password`：8~20 字符
- `title`：1~40 字符（服务端会 trim）
- `content`：1~10000 字符（服务端会 trim）
- 备忘录列表默认按 `updatedAt desc` 返回
- 数据隔离：所有备忘录仅能操作当前登录用户的数据

## 5. 接口总览

| 模块 | 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|---|
| 认证 | POST | `/api/v1/auth/register` | 否 | 用户注册 |
| 认证 | POST | `/api/v1/auth/login` | 否 | 用户登录 |
| 认证 | POST | `/api/v1/auth/logout` | 是 | 用户退出 |
| 备忘录 | GET | `/api/v1/memos` | 是 | 查询备忘录列表 |
| 备忘录 | GET | `/api/v1/memos/{id}` | 是 | 查询备忘录详情 |
| 备忘录 | POST | `/api/v1/memos` | 是 | 新建备忘录 |
| 备忘录 | PUT | `/api/v1/memos/{id}` | 是 | 更新备忘录 |
| 备忘录 | DELETE | `/api/v1/memos/{id}` | 是 | 删除备忘录 |

---

## 6. 认证模块

### 6.1 用户注册

- 方法与路径：`POST /api/v1/auth/register`
- 请求体：

```json
{
  "username": "zhangsan",
  "phone": "13800000000",
  "password": "12345678",
  "confirmPassword": "12345678",
  "agreeProtocol": true
}
```

- 成功返回：

```json
{
  "code": 0,
  "message": "注册成功",
  "data": {
    "userId": 1
  }
}
```

- 失败返回示例（参数错误）：

```json
{
  "code": 40001,
  "message": "用户名长度需为2~20个字符",
  "data": null
}
```

- 失败返回示例（冲突）：

```json
{
  "code": 40901,
  "message": "用户名或手机号已存在",
  "data": null
}
```

- 其他可能失败 message：
  - `手机号格式不正确`
  - `密码长度需为8~20个字符`
  - `两次输入密码不一致`
  - `请先同意用户协议`
  - `服务端异常`

### 6.2 用户登录

- 方法与路径：`POST /api/v1/auth/login`
- 请求体（account 支持用户名或手机号）：

```json
{
  "account": "zhangsan",
  "password": "12345678"
}
```

- 成功返回：

```json
{
  "code": 0,
  "message": "登录成功",
  "data": {
    "accessToken": "jwt-token",
    "expiresIn": 7200,
    "user": {
      "id": 1,
      "username": "zhangsan",
      "phone": "13800000000"
    }
  }
}
```

- 失败返回示例（参数错误）：

```json
{
  "code": 40001,
  "message": "账号或密码不能为空",
  "data": null
}
```

- 失败返回示例（鉴权失败）：

```json
{
  "code": 40101,
  "message": "账号或密码错误",
  "data": null
}
```

- 其他可能失败 message：
  - `服务端异常`

### 6.3 用户退出

- 方法与路径：`POST /api/v1/auth/logout`
- 请求头：`Authorization: Bearer <accessToken>`
- 请求体：无

- 成功返回：

```json
{
  "code": 0,
  "message": "退出成功",
  "data": null
}
```

- 失败返回示例（未登录）：

```json
{
  "code": 40101,
  "message": "未登录或登录已过期",
  "data": null
}
```

---

## 7. 备忘录模块

### 7.1 查询备忘录列表

- 方法与路径：`GET /api/v1/memos`
- 请求头：`Authorization: Bearer <accessToken>`
- Query 参数：
  - `page`：页码，默认 `1`
  - `pageSize`：每页数量，默认 `20`，最大 `100`
  - `keyword`：关键字（可选，匹配标题或内容）

- 成功返回：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "list": [
      {
        "id": 1,
        "title": "周会纪要",
        "content": "本周重点推进登录与备忘录模块",
        "createdAt": "2026-03-14T10:00:00.000Z",
        "updatedAt": "2026-03-14T10:30:00.000Z"
      }
    ],
    "page": 1,
    "pageSize": 20,
    "total": 1
  }
}
```

- 失败返回示例（未登录）：

```json
{
  "code": 40101,
  "message": "未登录或登录已过期",
  "data": null
}
```

### 7.2 查询备忘录详情

- 方法与路径：`GET /api/v1/memos/{id}`
- 请求头：`Authorization: Bearer <accessToken>`
- 路径参数：`id` 备忘录 ID

- 成功返回：

```json
{
  "code": 0,
  "message": "ok",
  "data": {
    "id": 1,
    "title": "周会纪要",
    "content": "本周重点推进登录与备忘录模块",
    "createdAt": "2026-03-14T10:00:00.000Z",
    "updatedAt": "2026-03-14T10:30:00.000Z"
  }
}
```

- 失败返回示例（参数错误）：

```json
{
  "code": 40001,
  "message": "备忘录ID不合法",
  "data": null
}
```

- 失败返回示例（不存在）：

```json
{
  "code": 40401,
  "message": "资源不存在",
  "data": null
}
```

### 7.3 新建备忘录

- 方法与路径：`POST /api/v1/memos`
- 请求头：`Authorization: Bearer <accessToken>`
- 请求体：

```json
{
  "title": "周会纪要",
  "content": "本周重点推进登录与备忘录模块"
}
```

- 成功返回：

```json
{
  "code": 0,
  "message": "创建成功",
  "data": {
    "id": 1
  }
}
```

- 失败返回示例（参数错误）：

```json
{
  "code": 40001,
  "message": "标题长度需为1~40个字符",
  "data": null
}
```

- 其他可能失败 message：
  - `内容长度需为1~10000个字符`
  - `未登录或登录已过期`
  - `服务端异常`

### 7.4 更新备忘录

- 方法与路径：`PUT /api/v1/memos/{id}`
- 请求头：`Authorization: Bearer <accessToken>`
- 路径参数：`id` 备忘录 ID
- 请求体：

```json
{
  "title": "周会纪要（更新）",
  "content": "本周重点推进登录、注册、备忘录完整链路"
}
```

- 成功返回：

```json
{
  "code": 0,
  "message": "更新成功",
  "data": null
}
```

- 失败返回示例（参数错误）：

```json
{
  "code": 40001,
  "message": "备忘录ID不合法",
  "data": null
}
```

- 失败返回示例（不存在）：

```json
{
  "code": 40401,
  "message": "资源不存在",
  "data": null
}
```

- 其他可能失败 message：
  - `标题长度需为1~40个字符`
  - `内容长度需为1~10000个字符`
  - `未登录或登录已过期`
  - `服务端异常`

### 7.5 删除备忘录

- 方法与路径：`DELETE /api/v1/memos/{id}`
- 请求头：`Authorization: Bearer <accessToken>`
- 路径参数：`id` 备忘录 ID

- 成功返回：

```json
{
  "code": 0,
  "message": "删除成功",
  "data": null
}
```

- 失败返回示例（参数错误）：

```json
{
  "code": 40001,
  "message": "备忘录ID不合法",
  "data": null
}
```

- 失败返回示例（不存在）：

```json
{
  "code": 40401,
  "message": "资源不存在",
  "data": null
}
```

---

## 8. 前端对接建议

- 登录成功后持久化 `accessToken`
- 业务请求统一注入 `Authorization` 请求头
- 统一拦截 `code !== 0` 作为失败处理
- 对 `40101` 统一跳转登录页
- 备忘录页面建议链路：`GET /memos` -> `GET /memos/{id}` -> `PUT /memos/{id}`
