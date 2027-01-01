import { describe, it, expect } from '@jest/globals';
import insomniaToBruno from '../../src/insomnia/insomnia-to-bruno';

describe('insomnia-collection', () => {
  it('should correctly import a valid Insomnia v5 collection file', async () => {
    const brunoCollection = insomniaToBruno(insomniaCollection);

    expect(brunoCollection).toMatchObject(expectedOutput);
  });

  it('should import v5 empty mimeType bodies as Bruno text bodies', async () => {
    const brunoCollection = insomniaToBruno(insomniaCollectionWithEmptyMimeTypeBody);

    expect(brunoCollection.items[0].request.body).toMatchObject({
      mode: 'text',
      text: 'line1\nline2\n{{base_url}}',
      json: null,
      xml: null
    });
  });

  it('should ignore v5 empty raw bodies when mimeType is blank', async () => {
    const brunoCollection = insomniaToBruno(insomniaCollectionWithEmptyMimeTypeAndEmptyTextBody);

    expect(brunoCollection.items[0].request.body).toMatchObject({
      mode: 'none',
      text: null,
      json: null,
      xml: null
    });
  });

  it('should normalize variables in v5 GraphQL query and variables', async () => {
    const brunoCollection = insomniaToBruno(insomniaCollectionWithGraphqlVariables);
    const { query, variables } = brunoCollection.items[0].request.body.graphql;

    expect(query).toBe('query User($id: ID!) { user(id: $id, lang: "{{lang}}") { name } }');
    expect(JSON.parse(variables)).toEqual({
      id: '{{user_id}}',
      filter: { tags: ['{{tag}}', 'static'] }
    });
  });

  it('should import v5 GraphQL requests without variables', async () => {
    const brunoCollection = insomniaToBruno(insomniaCollectionWithoutGraphqlVariables);

    expect(brunoCollection.items[0].request.body.graphql).toMatchObject({
      query: '{ ping }',
      variables: ''
    });
  });
});

const insomniaCollectionWithGraphqlVariables = {
  type: 'collection.insomnia.rest/5.0',
  name: 'GraphQL Collection',
  collection: [
    {
      name: 'Get User',
      url: '{{ _.base_url }}/graphql',
      method: 'POST',
      body: {
        mimeType: 'application/graphql',
        text: JSON.stringify({
          query: 'query User($id: ID!) { user(id: $id, lang: "{{ _.lang }}") { name } }',
          variables: {
            id: '{{ _.user_id }}',
            filter: { tags: ['{{ _.tag }}', 'static'] }
          }
        })
      }
    }
  ]
};

const insomniaCollectionWithoutGraphqlVariables = {
  type: 'collection.insomnia.rest/5.0',
  name: 'GraphQL Collection',
  collection: [
    {
      name: 'Ping',
      url: 'https://example.com/graphql',
      method: 'POST',
      body: {
        mimeType: 'application/graphql',
        text: JSON.stringify({ query: '{ ping }' })
      }
    }
  ]
};

const insomniaCollection = `
type: collection.insomnia.rest/5.0
name: Hello World Workspace Insomnia
meta:
  id: wrk_9381cf78cb0a4eaaab1d571f29f928dc
  created: 1744194421962
  modified: 1744194421962
collection:
  - name: Folder1
    meta:
      id: fld_6beacec0bd2f4370be98169217e82a2c
      created: 1744194421968
      modified: 1744194421968
      sortKey: -1744194421968
    children:
      - url: https://testbench-sanity.usebruno.com/ping
        name: Request1
        meta:
          id: req_e9fbdc9c88984068a04f442e052d4ff1
          created: 1744194421965
          modified: 1744194421965
          isPrivate: false
          sortKey: -1744194421965
        method: GET
        parameters:
          - name: date
            value: 2022-10-28
        settings:
          renderRequestBody: true
          encodeUrl: true
          followRedirects: global
          cookies:
            send: true
            store: true
          rebuildPath: true
  - name: Folder2
    meta:
      id: fld_96508d79bf06420a853b07482ab280d7
      created: 1744194421969
      modified: 1744194421969
      sortKey: -1744194421969
    children:
      - url: https://testbench-sanity.usebruno.com/ping
        name: Request2
        meta:
          id: req_3c572aa26a964f1f800bfa5c53cacb75
          created: 1744194421967
          modified: 1744194421967
          isPrivate: false
          sortKey: -1744194421968
        method: GET
        settings:
          renderRequestBody: true
          encodeUrl: false
          followRedirects: global
          cookies:
            send: true
            store: true
          rebuildPath: true
cookieJar:
  name: Default Jar
  meta:
    id: jar_9ecb97079037c7d5bb888f0bfdec9b0e1275c6d1
    created: 1744194421971
    modified: 1744194421971
environments:
  name: Imported Environment
  meta:
    id: env_a8a9a8ff952d4d079edf53f8ee22a423
    created: 1744194421970
    modified: 1744194421970
    isPrivate: false
  data:
    var1: value1
    var2: value2
`;

const expectedOutput = {
  environments: [
    {
      name: 'Imported Environment',
      variables: [
        {
          name: 'var1',
          value: 'value1',
          type: 'text',
          enabled: true,
          secret: false
        },
        {
          name: 'var2',
          value: 'value2',
          type: 'text',
          enabled: true,
          secret: false
        }
      ]
    }
  ],
  items: [
    {
      items: [
        {
          name: 'Request1',
          request: {
            auth: {
              basic: null,
              bearer: null,
              digest: null,
              mode: 'none'
            },
            body: {
              formUrlEncoded: [],
              json: null,
              mode: 'none',
              multipartForm: [],
              text: null,
              xml: null
            },
            headers: [],
            method: 'GET',
            params: [
              {
                enabled: true,
                name: 'date',
                type: 'query',
                value: '2022-10-28'
              }
            ],
            url: 'https://testbench-sanity.usebruno.com/ping'
          },
          seq: 1,
          type: 'http-request',
          uid: 'mockeduuidvalue123456',
          settings: {
            encodeUrl: true,
            forwardAuthorizationHeader: false
          }
        }
      ],
      name: 'Folder1',
      type: 'folder',
      uid: 'mockeduuidvalue123456'
    },
    {
      items: [
        {
          name: 'Request2',
          request: {
            auth: {
              basic: null,
              bearer: null,
              digest: null,
              mode: 'none'
            },
            body: {
              formUrlEncoded: [],
              json: null,
              mode: 'none',
              multipartForm: [],
              text: null,
              xml: null
            },
            headers: [],
            method: 'GET',
            params: [],
            url: 'https://testbench-sanity.usebruno.com/ping'
          },
          seq: 1,
          type: 'http-request',
          uid: 'mockeduuidvalue123456',
          settings: {
            encodeUrl: false,
            forwardAuthorizationHeader: false
          }
        }
      ],
      name: 'Folder2',
      type: 'folder',
      uid: 'mockeduuidvalue123456'
    }
  ],
  name: 'Hello World Workspace Insomnia',
  uid: 'mockeduuidvalue123456',
  version: '1'
};

const insomniaCollectionWithEmptyMimeTypeBody = `
type: collection.insomnia.rest/5.0
name: Text Body Workspace
collection:
  - url: https://example.com/raw
    name: Raw Text Body
    method: POST
    body:
      mimeType: ""
      text: |-
        line1
        line2
        {{ base_url }}
`;

const insomniaCollectionWithEmptyMimeTypeAndEmptyTextBody = `
type: collection.insomnia.rest/5.0
name: Empty Text Body Workspace
collection:
  - url: https://example.com/raw-empty
    name: Empty Raw Text Body
    method: POST
    body:
      mimeType: ""
      text: ""
`;
