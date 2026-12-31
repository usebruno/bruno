import styled from 'styled-components';

const tabNameFade = (fadeWidth) => (props) => `
  mask-image: linear-gradient(
    to right,
    ${props.theme.requestTabs.color} 0%,
    ${props.theme.requestTabs.color} calc(100% - ${fadeWidth}),
    transparent 100%
  );
  -webkit-mask-image: linear-gradient(
    to right,
    ${props.theme.requestTabs.color} 0%,
    ${props.theme.requestTabs.color} calc(100% - ${fadeWidth}),
    transparent 100%
  );
`;

const Wrapper = styled.div`
  position: relative;

  .tab-strip {
    position: relative;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.1875rem;
    background: ${(props) => props.theme.sidebar.bg};

    &::after {
      content: '';
      position: absolute;
      bottom: 0;
      left: 0;
      right: 0;
      height: 0.0625rem;
      background: ${(props) => props.theme.sidebar.collection.item.hoverBg};
      z-index: 0;
    }

    &.has-tabs {
      padding-left: 0.5rem;
    }
  }

  .scroll-chevrons {
    flex-shrink: 0;

    &.hidden {
      display: none;
    }
  }

  .tabs-scroll-container {
    flex: 0 1 auto;
    min-width: 0;
    align-self: stretch;
    overflow-x: auto;
    overflow-y: clip;
    scrollbar-width: none;

    &::-webkit-scrollbar {
      display: none;
    }
  }

  ul {
    height: 100%;
    padding: 0 0.1875rem;
    margin: 0;
    display: flex;
    align-items: center;
    position: relative;

    li {
      display: inline-flex;
      max-width: 11.25rem;
      min-width: 5rem;
      list-style: none;
      cursor: pointer;
      font-size: ${(props) => props.theme.font.size.base};
      line-height: 1.3125rem;
      position: relative;
      margin-right: 0.1875rem;
      color: ${(props) => props.theme.requestTabs.color};
      background: transparent;
      border: 0.0625rem solid transparent;
      padding: 0.125rem 0;
      flex-shrink: 0;

      .tab-container {
        width: 100%;
        position: relative;
        overflow: hidden;
      }

      &:nth-last-child(1) {
        margin-right: 0.25rem;
      }

      &.has-overflow:not(:hover) .tab-name {
        ${tabNameFade('0.75rem')}
      }

      &.has-overflow:hover .tab-name {
        ${tabNameFade('0.5rem')}
      }

      &.active {
        background: ${(props) => props.theme.bg};
        border-color: ${(props) => props.theme.sidebar.collection.item.hoverBg};
        border-bottom-color: ${(props) => props.theme.bg};
        border-radius: ${(props) => props.theme.border.radius.md} ${(props) => props.theme.border.radius.md} 0 0;
        z-index: 1;
        padding-bottom: 0.375rem;
        margin-bottom: -0.25rem;

        &::before {
          content: '';
          position: absolute;
          bottom: -0.0625rem;
          left: -0.5rem;
          width: 0.5rem;
          height: 0.5rem;
          background: transparent;
          border-bottom-right-radius: ${(props) => props.theme.border.radius.base};
          box-shadow: 0.1875rem 0.1875rem 0 0 ${(props) => props.theme.bg};
          border-right: 0.0625rem solid ${(props) => props.theme.sidebar.collection.item.hoverBg};
          border-bottom: 0.0625rem solid ${(props) => props.theme.sidebar.collection.item.hoverBg};
        }

        &::after {
          content: '';
          position: absolute;
          bottom: -0.0625rem;
          right: -0.5rem;
          width: 0.5rem;
          height: 0.5rem;
          background: transparent;
          border-bottom-left-radius: ${(props) => props.theme.border.radius.base};
          box-shadow: -0.1875rem 0.1875rem 0 0 ${(props) => props.theme.bg};
          border-left: 0.0625rem solid ${(props) => props.theme.sidebar.collection.item.hoverBg};
          border-bottom: 0.0625rem solid ${(props) => props.theme.sidebar.collection.item.hoverBg};
        }
      }

      &:not(.active) {
        border-radius: ${(props) => props.theme.border.radius.base};
        transition: background-color 0.12s ease;

        .close-gradient {
          background-image: linear-gradient(90deg, transparent 0%, ${(props) => props.theme.sidebar.bg} 40%);
        }

        &::after {
          content: '';
          position: absolute;
          top: 25%;
          right: -0.125rem;
          width: 0.0625rem;
          height: 50%;
          background: ${(props) => props.theme.border.border1};
          transition: opacity 0.12s ease;
        }

        &:last-child::after,
        &:hover::after,
        &:has(+ li.active)::after,
        &:has(+ li:hover)::after {
          opacity: 0;
        }

        &:hover {
          background: ${(props) => props.theme.sidebar.collection.item.hoverBg};

          .close-gradient {
            background-image: linear-gradient(90deg, transparent 0%, ${(props) => props.theme.sidebar.collection.item.hoverBg} 40%);
          }
        }
      }
    }
  }

  .special-tab-icon {
    color: ${(props) => props.theme.primary.text};
  }
`;

export default Wrapper;
