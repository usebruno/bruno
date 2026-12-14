import { useState } from 'react';
import { isDraggingFiles } from '../../utils/dropped-items';

const useFileDrop = ({ onDrop }) => {
  const [showDropOverlay, setShowDropOverlay] = useState(false);

  const handleDragEnter = (event) => {
    event.preventDefault();
    if (isDraggingFiles(event)) {
      setShowDropOverlay(true);
    }
  };

  const handleDragOver = (event) => {
    if (!isDraggingFiles(event)) {
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (event) => {
    event.preventDefault();
    if (!event.currentTarget.contains(event.relatedTarget)) {
      setShowDropOverlay(false);
    }
  };

  const handleDrop = (event) => {
    if (!isDraggingFiles(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    setShowDropOverlay(false);
    onDrop(event.dataTransfer);
  };

  return {
    showDropOverlay,
    dropHandlers: {
      onDragEnter: handleDragEnter,
      onDragOver: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop
    }
  };
};

export default useFileDrop;
