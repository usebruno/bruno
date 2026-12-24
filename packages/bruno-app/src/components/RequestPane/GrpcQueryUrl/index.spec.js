/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';

const mockScheduledSlots = [];
const mockLoadCalls = [];
const mockToast = { success: jest.fn(), error: jest.fn() };

jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: {
    success: (...args) => mockToast.success(...args),
    error: (...args) => mockToast.error(...args)
  }
}));

jest.mock('hooks/useReflectionManagement/index', () => ({
  __esModule: true,
  default: () => ({
    isLoadingMethods: false,
    reflectionCache: {},
    loadMethodsFromReflection: () => new Promise((resolve) => mockLoadCalls.push({ resolve })),
    scheduleReflection: (url, onDone) => mockScheduledSlots.push({ url, onDone }),
    hasCachedMethods: () => false,
    getCachedMethods: () => [],
    clearCacheForUrl: jest.fn(),
    clearAllCache: jest.fn()
  })
}));

jest.mock('hooks/useProtoFileManagement/index', () => ({
  __esModule: true,
  default: () => ({
    isLoadingMethods: false,
    loadMethodsFromProtoFile: () => Promise.resolve({ methods: [], error: null })
  })
}));

jest.mock('utils/network/index', () => ({
  cancelGrpcConnection: jest.fn(() => Promise.resolve()),
  endGrpcConnection: jest.fn(() => Promise.resolve())
}));

jest.mock('providers/ReduxStore/slices/collections', () => ({
  requestUrlChanged: (payload) => ({ type: 'requestUrlChanged', payload }),
  updateRequestMethod: (payload) => ({ type: 'updateRequestMethod', payload }),
  updateRequestProtoPath: (payload) => ({ type: 'updateRequestProtoPath', payload })
}));

jest.mock('providers/ReduxStore/slices/collections/actions', () => ({
  saveRequest: () => () => Promise.resolve(),
  generateGrpcurlCommand: () => () => Promise.resolve({ success: true, command: 'grpcurl' })
}));

jest.mock('components/SingleLineEditor/index', () => {
  const ReactLib = require('react');
  return ReactLib.forwardRef(function MockEditor({ value, onChange }, ref) {
    const [text, setText] = ReactLib.useState(value);
    ReactLib.useImperativeHandle(ref, () => ({
      editor: { getCursor: () => ({ line: 0, ch: 0 }), setCursor: () => {} }
    }));
    return (
      <input
        data-testid="grpc-url-input"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onChange(e.target.value);
        }}
      />
    );
  });
});

jest.mock('./MethodDropdown', () => {
  return function MockMethodDropdown({ grpcMethods }) {
    return <div data-testid="loaded-method-count">{grpcMethods.length}</div>;
  };
});

jest.mock('./ProtoFileDropdown', () => () => null);
jest.mock('./GrpcurlModal', () => () => null);
jest.mock('./StyledWrapper', () => {
  return function MockStyledWrapper({ children }) {
    return <div>{children}</div>;
  };
});
jest.mock('ui/Tooltip', () => {
  return function MockTooltip({ children }) {
    return <>{children}</>;
  };
});

jest.mock('providers/Theme', () => ({
  useTheme: () => ({
    storedTheme: 'light',
    theme: {
      request: { grpc: '#0f0' },
      requestTabs: { icon: { color: '#999' } },
      requestTabPanel: { url: { icon: '#999' } },
      draftColor: '#ff0',
      colors: { text: { green: '#0f0' } }
    }
  })
}));

import GrpcQueryUrl from './index';

const SERVED_URL = 'grpc://localhost:50051';

const item = {
  uid: 'req-1',
  type: 'grpc-request',
  request: { url: '', method: '', methodType: '', protoPath: '' }
};

const collection = {
  uid: 'col-1',
  activeEnvironmentUid: null,
  environments: [],
  runtimeVariables: {}
};

const reflectionResult = {
  methods: [{ path: '/hello.HelloService/SayHello', type: 'unary' }],
  error: null,
  fromCache: false,
  resolvedUrl: SERVED_URL
};

const SWITCH_GLOBAL_ENVIRONMENT = 'test/switchGlobalEnvironment';

const renderGrpcQueryUrl = () => {
  const store = configureStore({
    reducer: {
      collections: (state = { collections: [collection], activeConnections: [] }) => state,
      globalEnvironments: (state = { activeGlobalEnvironmentUid: null }, action) =>
        action.type === SWITCH_GLOBAL_ENVIRONMENT ? { activeGlobalEnvironmentUid: action.payload } : state
    }
  });

  const withCollection = (activeCollection) => (
    <Provider store={store}>
      <GrpcQueryUrl item={item} collection={activeCollection} handleRun={jest.fn()} />
    </Provider>
  );

  const { rerender } = render(withCollection(collection));

  return {
    switchEnvironment: (uid) => rerender(withCollection({ ...collection, activeEnvironmentUid: uid })),
    switchGlobalEnvironment: (uid) => store.dispatch({ type: SWITCH_GLOBAL_ENVIRONMENT, payload: uid })
  };
};

const typeUrl = (value) => fireEvent.change(screen.getByTestId('grpc-url-input'), { target: { value } });

describe('GrpcQueryUrl reflection slots', () => {
  beforeEach(() => {
    mockScheduledSlots.length = 0;
    mockLoadCalls.length = 0;
    jest.clearAllMocks();
  });

  it('applies the reflection a typed url queued when nothing supersedes it', async () => {
    renderGrpcQueryUrl();

    typeUrl(SERVED_URL);
    expect(mockScheduledSlots).toHaveLength(1);

    await act(async () => mockScheduledSlots[0].onDone(reflectionResult));

    expect(screen.getByTestId('loaded-method-count')).toHaveTextContent('1');
    expect(mockToast.success).toHaveBeenCalledWith('Loaded 1 gRPC methods from reflection');
  });

  it('drops the loaded methods when switching to an environment that leaves the endpoint blank', async () => {
    const { switchEnvironment } = renderGrpcQueryUrl();

    typeUrl(SERVED_URL);
    await act(async () => mockScheduledSlots[0].onDone(reflectionResult));
    expect(screen.getByTestId('loaded-method-count')).toHaveTextContent('1');

    const reflectionsBefore = mockLoadCalls.length;
    await act(async () => switchEnvironment('env-blank-host'));
    expect(mockLoadCalls).toHaveLength(reflectionsBefore + 1);

    const envSwitchReflection = mockLoadCalls[mockLoadCalls.length - 1];
    await act(async () => envSwitchReflection.resolve({ methods: [], error: null, resolvedUrl: null, skipped: true }));

    expect(screen.getByTestId('loaded-method-count')).toHaveTextContent('0');
    expect(mockToast.error).not.toHaveBeenCalled();
  });

  it('reflects again when the global environment changes', async () => {
    const { switchGlobalEnvironment } = renderGrpcQueryUrl();

    typeUrl(SERVED_URL);
    await act(async () => mockScheduledSlots[0].onDone(reflectionResult));
    expect(screen.getByTestId('loaded-method-count')).toHaveTextContent('1');

    const reflectionsBefore = mockLoadCalls.length;
    await act(async () => switchGlobalEnvironment('global-env-blank-host'));
    expect(mockLoadCalls).toHaveLength(reflectionsBefore + 1);

    const globalSwitchReflection = mockLoadCalls[mockLoadCalls.length - 1];
    await act(async () => globalSwitchReflection.resolve({ methods: [], error: null, resolvedUrl: null, skipped: true }));

    expect(screen.getByTestId('loaded-method-count')).toHaveTextContent('0');
  });

  it('orphans a reflection already in flight when the url is blanked before it lands', async () => {
    renderGrpcQueryUrl();

    typeUrl(SERVED_URL);
    typeUrl('');

    // Blanking the url schedules nothing, but it claims the slot the typed url was holding.
    expect(mockScheduledSlots).toHaveLength(2);

    await act(async () => mockScheduledSlots[0].onDone(reflectionResult));

    expect(screen.getByTestId('loaded-method-count')).toHaveTextContent('0');
    expect(mockToast.success).not.toHaveBeenCalled();
  });
});
