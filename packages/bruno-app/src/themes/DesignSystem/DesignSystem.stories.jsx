import {
  PrimaryColorsRender,
  BackgroundLayersRender,
  TextColorsRender,
  StatusColorsRender,
  BordersAndOverlaysRender
} from './Overview';

export default {
  title: 'Design System/Overview',
  parameters: {
    layout: 'padded'
  }
};

export const PrimaryColors = {
  render: PrimaryColorsRender
};

export const BackgroundLayers = {
  render: BackgroundLayersRender
};

export const TextColors = {
  render: TextColorsRender
};

export const StatusColors = {
  render: StatusColorsRender
};

export const BordersAndOverlays = {
  render: BordersAndOverlaysRender
};
