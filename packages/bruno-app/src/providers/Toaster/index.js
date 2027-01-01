import React from 'react';
import ToastStack from './ToastStack';

export const ToastContext = React.createContext();

export const ToastProvider = (props) => {
  return (
    <ToastContext.Provider {...props} value="toastProvider">
      <ToastStack />
      <div>{props.children}</div>
    </ToastContext.Provider>
  );
};

export default ToastProvider;
