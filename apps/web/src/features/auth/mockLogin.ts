type Role = 'STUDENT' | 'LECTURER'
export type LoginFixture = Role | 'refused'

export function mockLogin(fixture: LoginFixture): Response {
  if (fixture === 'refused') {
    return Response.json({ success: false, error: { code: 'INVALID_CREDENTIALS' } }, { status: 401 })
  }
  // The role preview consumes only the public user role from the login response.
  return Response.json({ success: true, data: { user: { role: fixture } } })
}

export async function previewRole(response: Response): Promise<Role> {
  if (response.status === 401) throw new Error('The fixture account was refused.')
  if (!response.ok) throw new Error('The login service is unavailable.')
  const body = await response.json()
  const role = body?.data?.user?.role
  if (body?.success !== true || (role !== 'STUDENT' && role !== 'LECTURER')) {
    throw new Error('The login response has no recognized role.')
  }
  return role
}
