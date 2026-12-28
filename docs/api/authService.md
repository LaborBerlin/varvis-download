# API Reference

## AuthService

Handles authentication with the Varvis API.

`new AuthService(logger, agent, apiUrl)` takes a Winston logger, an HTTP dispatcher, and the resolved Varvis API base URL.

### `getCsrfToken()`

Fetches the CSRF token required for login and returns a `Promise<string>`.

### `login(user)`

Logs in with `user.username` and `user.password`. Returns a promise that resolves to `{ csrfToken }` and stores the token
on the instance as `authService.token`.
