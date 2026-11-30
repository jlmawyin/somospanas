import React, { useEffect } from 'react';
import { CreateInterviewView } from './CreateInterviewView';

interface CreateEventViewProps {
  onEventCreated: (slug: string) => void;
  onCancel: () => void;
  onShowToast: (type: 'success' | 'error' | 'info' | 'warning', message: string, title?: string) => void;
  recoveryAvailable?: boolean;
}

/**
 * NAP-U3: /create es la entrevista con la avatar (la persona arma su reunión
 * conversando). El contrato de props no cambia para App.
 */
export const CreateEventView: React.FC<CreateEventViewProps> = ({
  onEventCreated,
  onCancel,
  onShowToast,
  recoveryAvailable = false,
}) => {
  // NAP-U17: el body acompaña al tema como en la portada (allí `portal-body`).
  useEffect(() => {
    try {
      document.body.classList.add('sp-tema-body');
    } catch {
      // Sin DOM no hay marco que teñir.
    }
    return () => {
      try {
        document.body.classList.remove('sp-tema-body');
      } catch {
        // El DOM ya se fue con la vista.
      }
    };
  }, []);
  return (
    <CreateInterviewView
      onDone={onEventCreated}
      onCancel={onCancel}
      onShowToast={onShowToast}
      recoveryAvailable={recoveryAvailable}
    />
  );
};
