jest.mock('nanoid', () => ({
  customAlphabet: () => () => 'mock-uid'
}));

import { browseMockServerSpec } from './actions';

describe('browseMockServerSpec', () => {
  const browse = () => browseMockServerSpec()(jest.fn(), jest.fn());

  it('resolves to the picked spec path, or null when the dialog is cancelled', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue({ success: true, specPath: '/specs/orders.yaml' }) };
    await expect(browse()).resolves.toBe('/specs/orders.yaml');
    expect(window.ipcRenderer.invoke).toHaveBeenCalledWith('renderer:mock-server-browse-spec');

    window.ipcRenderer.invoke.mockResolvedValue({ success: true, specPath: null });
    await expect(browse()).resolves.toBeNull();
  });

  it('surfaces a rejected file as an error', async () => {
    window.ipcRenderer = { invoke: jest.fn().mockResolvedValue({ success: false, error: 'Invalid file format.' }) };
    await expect(browse()).rejects.toThrow('Invalid file format.');
  });
});
