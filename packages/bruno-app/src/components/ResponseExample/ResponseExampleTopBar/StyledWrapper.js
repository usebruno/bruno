import styled from 'styled-components';

const StyledWrapper = styled.div`
  background-color: ${(props) => props.theme.bg};
  border-bottom: 1px solid ${(props) => props.theme.examples.border};

  .response-example-title {
    color: ${(props) => props.theme.text};
  }

  .response-example-description {
    color: ${(props) => props.theme.colors.text.muted};
    max-height: 10rem;
    overflow-y: auto;
  }

  .response-example-markdown {
    overflow-wrap: anywhere;

    p, ul, ol, pre, blockquote, table {
      margin: 0 0 0.5em;
    }

    p, li, h1, h2, h3, h4, h5, h6 {
      white-space: pre-wrap;
    }

    h1, h2, h3, h4, h5, h6 {
      margin: 0.5em 0;
      font-weight: 600;
      line-height: 1.3;
    }

    h1 { font-size: 1.5em; }
    h2 { font-size: 1.3em; }
    h3 { font-size: 1.15em; }

    ul, ol {
      padding-left: 1.5em;
    }

    ul { list-style-type: disc; }
    ol { list-style-type: decimal; }
    strong { font-weight: 600; }
    em { font-style: italic; }

    a {
      color: ${(props) => props.theme.textLink};
      text-decoration: underline;
    }

    code {
      background: ${(props) => props.theme.codemirror.bg};
      padding: 0.1em 0.3em;
      border-radius: 4px;
      white-space: pre-wrap;
    }

    pre {
      background: ${(props) => props.theme.codemirror.bg};
      padding: 0.5em;
      overflow-x: auto;

      code {
        padding: 0;
        white-space: pre;
      }
    }

    blockquote {
      padding-left: 1em;
      border-left: 2px solid ${(props) => props.theme.examples.border};
    }

    > :first-child { margin-top: 0; }
    > :last-child { margin-bottom: 0; }
  }

  .primary-btn {
    background-color: ${(props) => props.theme.examples.buttonColor};
    border: 1px solid ${(props) => props.theme.examples.buttonColor};
    color: white;
  }

  .secondary-btn {
    background-color: transparent;
    color: ${(props) => props.theme.text};
    border: 1px solid ${(props) => props.theme.examples.border};

    svg {
      color: ${(props) => props.theme.text};
    }
  }

  .example-input-label {
    display: block;
    font-size: ${(props) => props.theme.font.size.base};
    font-weight: 500;
    color: ${(props) => props.theme.text};
    margin-bottom: 4px;
  }

  .example-input {
    width: 100%;
    padding: 8px 12px;
    border: 1px solid ${(props) => props.theme.examples.border};
    border-radius: 6px;
    background-color: transparent;
    color: ${(props) => props.theme.text};
    font-family: inherit;
    font-size: ${(props) => props.theme.font.size.base};
    line-height: 1.5;
    transition: all 0.2s ease;
    outline: none;
    box-shadow: none;

    &::placeholder {
      color: ${(props) => props.theme.input.placeholder.color};
      opacity: ${(props) => props.theme.input.placeholder.opacity};
    }

    &:focus {
      border-color: ${(props) => props.theme.input.focusBorder};
      outline: none;
      box-shadow: none;
    }

    &:disabled {
      background-color: transparent;
      color: ${(props) => props.theme.text};
      cursor: not-allowed;
      opacity: 0.6;
    }
  }

  .example-input-description {
    font-size: ${(props) => props.theme.font.size.base};
    line-height: 1.6;
    resize: none;
    min-height: 80px;
  }
`;

export default StyledWrapper;
