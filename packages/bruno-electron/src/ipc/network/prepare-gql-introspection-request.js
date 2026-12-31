const { get, each } = require('lodash');
const { interpolate } = require('@usebruno/common');
const { getIntrospectionQuery } = require('graphql');
const interpolateVars = require('./interpolate-vars');
const { setAuthHeaders } = require('./prepare-request');

const prepareGqlIntrospectionRequest = (endpoint, resolvedVars, request, collectionRoot) => {
  if (endpoint && endpoint.length) {
    endpoint = interpolate(endpoint, resolvedVars);
  }

  const queryParams = {
    query: getIntrospectionQuery({ inputValueDeprecation: true })
  };

  let axiosRequest = {
    method: 'POST',
    url: endpoint,
    headers: {
      ...mapHeaders(request.headers, get(collectionRoot, 'request.headers', []), resolvedVars),
      'Accept': 'application/json',
      'Content-Type': 'application/json'
    },
    data: JSON.stringify(queryParams)
  };

  axiosRequest = setAuthHeaders(axiosRequest, request, collectionRoot);

  // mode marks it as a graphql request for the HTTP version (set after interpolation, which treats
  // a graphql-mode body as {query, variables} and this one is already a JSON string)
  return { ...interpolateVars(axiosRequest, resolvedVars), mode: 'graphql' };
};

const mapHeaders = (requestHeaders, collectionHeaders, resolvedVars) => {
  const headers = {};

  // Add collection headers first
  each(collectionHeaders, (h) => {
    if (h.enabled) {
      headers[h.name] = interpolate(h.value, resolvedVars);
    }
  });

  // Then add request headers, which will overwrite if names overlap
  each(requestHeaders, (h) => {
    if (h.enabled) {
      headers[h.name] = interpolate(h.value, resolvedVars);
    }
  });

  return headers;
};

module.exports = prepareGqlIntrospectionRequest;
