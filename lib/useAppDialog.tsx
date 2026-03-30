import React, { useMemo, useState } from 'react';
import { AppDialog, AppDialogAction } from '../components/AppDialog';

type DialogConfig = {
  title: string;
  message: string;
  actions?: AppDialogAction[];
};

export function useAppDialog() {
  const [dialog, setDialog] = useState<DialogConfig | null>(null);

  const closeDialog = () => setDialog(null);

  const showDialog = (config: DialogConfig) => {
    setDialog({
      ...config,
      actions:
        config.actions && config.actions.length > 0
          ? config.actions
          : [{ label: 'OK', variant: 'primary' }],
    });
  };

  const dialogNode = useMemo(
    () =>
      dialog ? (
        <AppDialog
          visible
          title={dialog.title}
          message={dialog.message}
          actions={dialog.actions ?? []}
          onClose={closeDialog}
        />
      ) : null,
    [dialog]
  );

  return { showDialog, closeDialog, dialogNode };
}
