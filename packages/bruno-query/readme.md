# bruno-query

Bruno query with deep navigation, filter and map support

Easy array navigation
```js
get(data, 'customer.orders.items.amount')
```
Deep navigation .. double dots
```js
get(data, '..items.amount')
```
Deep navigation returns an array even for one match. For a response like
`{"auth":{"token":"abc"}}`, use `res("auth.token")` in post-response Vars
to get the string for a header. For this example, `res("..token")` returns
`["abc"]` and `res("..token[0]")` selects the first match. Prefer the direct
path when you know it. Recursive lookups can throw if a sibling value is
`null`, for example in `{"auth":{"token":"abc"},"error":null}`.

Array indexing
```js
get(data, '..items[0].amount')
```
Array filtering [?] with corresponding filter function
```js
get(data, '..items[?].amount', i => i.amount > 20) 
```
Array filtering [?] with simple object predicate, same as (i => i.id === 2 && i.amount === 20)
```js
get(data, '..items[?]', { id: 2, amount: 20 }) 
```
Array mapping [?] with corresponding mapper function
```js
get(data, '..items..amount[?]', amt => amt + 10) 
```

### Publish to Npm Registry
```bash
npm publish --access=public
```
