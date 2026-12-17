import CodeMirror from 'codemirror';
import 'codemirror/addon/mode/overlay';
import { defineCodeMirrorBrunoVariablesMode, getPathParamTokens } from './codemirror';

describe('URL path parameter highlighting', () => {
  it('keeps an exact saved name with an unresolved value', () => {
    expect(getPathParamTokens('/:query.:ext', { 'query.:ext': undefined })).toEqual([
      { name: 'query.:ext', start: 0, end: 12 }
    ]);
  });

  it('uses separate hover ranges for each name and ignores query values', () => {
    expect(getPathParamTokens('/geo/:query.:ext?next=/:other')).toEqual([
      { name: 'query', start: 4, end: 11 },
      { name: 'ext', start: 11, end: 16 }
    ]);
  });

  it('ignores the question mark inside a prompt variable in the host', () => {
    expect(getPathParamTokens('{{?host}}/:id')).toEqual([{ name: 'id', start: 9, end: 13 }]);
  });

  it('highlights resolved and unresolved names independently', () => {
    defineCodeMirrorBrunoVariablesMode({ pathParams: { query: 'Paris' } }, 'text/plain', true, false);
    const mode = CodeMirror.getMode({}, 'brunovariables');
    const state = CodeMirror.startState(mode);
    const stream = new CodeMirror.StringStream('/:query.:ext');
    expect(mode.token(stream, state)).toMatch(/^variable-valid /);
    expect(stream.current()).toBe('/:query');
    stream.start = stream.pos;
    expect(mode.token(stream, state)).toMatch(/^variable-invalid /);
    expect(stream.current()).toBe('.:ext');
  });
});
