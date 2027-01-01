const VarsRuntime = require('../src/runtime/vars-runtime');

describe('post-response variable errors', () => {
  const evaluate = (response) => {
    const runtime = new VarsRuntime({ runtime: 'nodevm' });
    const vars = [{ name: 'userId', value: 'res.body.user.id', enabled: true }];
    const request = { method: 'GET', url: 'https://example.com/user', headers: {} };
    return runtime.runPostResponseVars(vars, request, response, {}, {}, '.', {});
  };

  it.each([404, 500])('reports HTTP %i alongside the failing variable', (status) => {
    const { error } = evaluate({ status, data: {} });
    expect(error).toContain(`HTTP ${status}`);
    expect(error).toMatch(/userId: .+/);
  });

  it('omits the HTTP label when the status is unavailable', () => {
    const { error } = evaluate({ data: {} });
    expect(error).toContain('userId:');
    expect(error).not.toContain('HTTP');
  });

  it('still evaluates variables on an error response with the expected data', () => {
    const result = evaluate({ status: 404, data: { user: { id: 42 } } });
    expect(result.error).toBeNull();
    expect(result.runtimeVariables.userId).toBe(42);
  });
});
