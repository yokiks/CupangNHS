// In-memory stand-in for the parts of the Supabase client the lib modules
// use. Not a database: select() strings are ignored, so put any joined
// objects straight into the rows. Errors come back as { message, code },
// like the real client.
//
//   const db = fakeSupabase({
//     tables: { profiles: [{ id: 'u1', ... }] },
//     rpc: { registration_conflict: (params, db) => null },
//   })
//   db.calls  // every rpc, update and auth call, in order: [{ type, name, params }]
//
// Pass session: { user: { id } } to start signed in.

const fail = (message, code) => ({ data: null, error: { message, code } })

// Filters, then sorts by every order() in turn (later ones break ties), then
// limits, the way PostgREST builds one SQL query from the chain.
const query = (rows, { onUpdate } = {}) => {
  const filters = []
  let changes = null
  const orders = []
  let max = Infinity
  const run = () => {
    const filtered = rows.filter((row) => filters.every((keep) => keep(row)))
    filtered.sort((a, b) => {
      for (const { column, ascending } of orders) {
        if (a[column] !== b[column]) return (a[column] > b[column] ? 1 : -1) * (ascending ? 1 : -1)
      }
      return 0
    })
    return filtered.slice(0, max)
  }
  const copies = () => run().map((row) => ({ ...row }))
  const builder = {
    select: () => builder,
    // update(values).eq(...) changes the matching rows in place when awaited.
    update: (values) => { changes = values; return builder },
    eq: (column, value) => { filters.push((row) => row[column] === value); return builder },
    in: (column, values) => { filters.push((row) => values.includes(row[column])); return builder },
    // Only the form the lib modules use: not(column, 'in', '(a,b)').
    not: (column, operator, list) => {
      if (operator !== 'in') throw new Error(`fakeSupabase: not(${operator}) is not supported`)
      const values = list.replace(/^\(|\)$/g, '').split(',')
      filters.push((row) => !values.includes(row[column]))
      return builder
    },
    order: (column, { ascending = true } = {}) => { orders.push({ column, ascending }); return builder },
    limit: (count) => { max = count; return builder },
    // Reads hand out copies, like rows parsed from a real response.
    maybeSingle: async () => ({ data: copies()[0] ?? null, error: null }),
    single: async () => {
      const result = copies()
      return result.length === 1 ? { data: result[0], error: null } : fail('Expected one row')
    },
    then: (resolve, reject) => {
      if (changes) {
        const matched = run()
        matched.forEach((row) => Object.assign(row, changes))
        onUpdate?.(changes, matched)
        return Promise.resolve({ data: null, error: null }).then(resolve, reject)
      }
      return Promise.resolve({ data: copies(), error: null }).then(resolve, reject)
    },
  }
  return builder
}

export const fakeSupabase = ({ tables = {}, rpc = {}, users = [], onSignUp, session = null } = {}) => {
  const db = {
    tables: Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, [...rows]])),
    users: [...users],
    session,
    calls: [],
  }

  db.from = (table) => query(db.tables[table] || [], {
    onUpdate: (values) => db.calls.push({ type: 'update', name: table, params: values }),
  })

  db.rpc = async (name, params) => {
    db.calls.push({ type: 'rpc', name, params })
    const handler = rpc[name]
    if (!handler) return fail(`Unknown function ${name}`)
    try {
      return { data: (await handler(params, db)) ?? null, error: null }
    } catch (error) {
      return fail(error.message, error.code)
    }
  }

  const startSession = (user) => {
    db.session = { user: { id: user.id, email: user.email } }
    return db.session
  }

  db.auth = {
    signUp: async ({ email, password, options }) => {
      db.calls.push({ type: 'auth', name: 'signUp', params: { email } })
      if (db.users.some((user) => user.email === email)) {
        return { data: { user: null, session: null }, ...fail('User already registered', 'user_already_exists') }
      }
      const user = { id: `user-${db.users.length + 1}`, email, password, metadata: options?.data || {} }
      db.users.push(user)
      onSignUp?.(user, db)
      return { data: { user: { id: user.id }, session: startSession(user) }, error: null }
    },
    signInWithPassword: async ({ email, password }) => {
      db.calls.push({ type: 'auth', name: 'signInWithPassword', params: { email } })
      const user = db.users.find((candidate) => candidate.email === email && candidate.password === password)
      if (!user) return { data: { session: null }, ...fail('Invalid login credentials', 'invalid_credentials') }
      return { data: { session: startSession(user) }, error: null }
    },
    signOut: async () => {
      db.calls.push({ type: 'auth', name: 'signOut' })
      db.session = null
      return { error: null }
    },
    getSession: async () => ({ data: { session: db.session }, error: null }),
  }

  return db
}

// Stand-in for lib/storage: records uploads and removals and signs any path.
export const fakeStorage = ({ failUpload } = {}) => {
  const storage = {
    uploads: [],
    removed: [],
    uploadProfilePhoto: async (userId, blob) => {
      if (failUpload) throw new Error(failUpload)
      const upload = { path: `${userId}/profile-${storage.uploads.length + 1}.jpg`, originalName: 'profile-photo.jpg', mime: 'image/jpeg', size: blob.size }
      storage.uploads.push(upload)
      return upload
    },
    removeFile: async (bucket, path) => {
      storage.removed.push(`${bucket}/${path}`)
    },
    uploadSchoolIdProof: async (userId, file) => {
      if (failUpload) throw new Error(failUpload)
      const upload = { path: `${userId}/school-id.png`, originalName: file.name, mime: file.type, size: file.size }
      storage.uploads.push(upload)
      return upload
    },
    signedUrl: async (bucket, path) => (path ? `https://signed.test/${bucket}/${path}` : null),
  }
  return storage
}
