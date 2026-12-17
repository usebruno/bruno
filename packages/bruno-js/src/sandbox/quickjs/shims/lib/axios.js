const axios = require('axios');
const { cleanJson } = require('../../../../utils');
const { marshallToVm } = require('../../utils');

const methods = ['get', 'post', 'put', 'patch', 'delete'];

const buildAxiosErrorData = (err) => {
  return {
    message: err.message,
    code: err.code,
    isAxiosError: err.isAxiosError,
    ...(err.response && {
      response: {
        status: err.response.status,
        statusText: err.response.statusText,
        headers: err.response.headers,
        data: err.response.data
      }
    }),
    ...(err.config && {
      config: {
        url: err.config.url,
        method: err.config.method,
        headers: err.config.headers,
        data: err.config.data
      }
    })
  };
};

const addAxiosShimToContext = async (vm) => {
  const register = (name, request) => {
    const axiosHandle = vm.newFunction(name, (customStatus, ...args) => {
      const validateInVm = vm.dump(customStatus);
      const nativeArgs = args.map(vm.dump);
      const promise = vm.newPromise();
      request(...nativeArgs)
        .then((response) => {
          const { status, headers, data } = response || {};
          const result = validateInVm
            ? buildAxiosErrorData({ response, config: response.config })
            : { status, headers, data };
          promise.resolve(marshallToVm(cleanJson(result), vm));
        })
        .catch((err) => {
          promise.reject(marshallToVm(cleanJson(buildAxiosErrorData(err)), vm));
        });
      promise.settled.then(vm.runtime.executePendingJobs);
      return promise.handle;
    });
    axiosHandle.consume((handle) => vm.setProp(vm.global, name, handle));
  };

  register('__bruno__axios', axios);
  methods.forEach((method) => register(`__bruno__axios__${method}`, axios[method]));

  // vm.dump drops functions. Keep the predicate and its closure inside QuickJS,
  // and ask Axios to pass through all HTTP statuses only for those calls.
  vm.evalCode(`
    (() => {
      const wrap = (request, configIndex) => (...args) => {
        const index = configIndex ?? (typeof args[0] === 'string' ? 1 : 0);
        const validateStatus = args[index]?.validateStatus;
        if (typeof validateStatus !== 'function') {
          return request(false, ...args);
        }

        args[index] = { ...args[index], validateStatus: null };
        return request(true, ...args).then(({ response, config }) => {
          const { status, headers, data } = response;
          if (!status || validateStatus(status)) {
            return { status, headers, data };
          }
          throw {
            message: 'Request failed with status code ' + status,
            code: status >= 400 && status < 500 ? 'ERR_BAD_REQUEST' : 'ERR_BAD_RESPONSE',
            isAxiosError: true,
            response,
            config
          };
        });
      };

      globalThis.axios = wrap(__bruno__axios);
      ${methods.map((method) => {
        const configIndex = ['post', 'put', 'patch'].includes(method) ? 2 : 1;
        return `globalThis.axios.${method} = wrap(__bruno__axios__${method}, ${configIndex});`;
      }).join('\n')}
      globalThis.requireObject = { ...globalThis.requireObject, axios: globalThis.axios };
    })();
  `);
};

module.exports = addAxiosShimToContext;
