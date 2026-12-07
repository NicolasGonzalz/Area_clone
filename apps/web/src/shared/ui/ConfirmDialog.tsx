import { Dialog, DialogTrigger, Heading, Modal, ModalOverlay } from 'react-aria-components'
import Button from './Button'
import styles from './ConfirmDialog.module.css'

type Props = {
  triggerLabel: string
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
  isPending: boolean
  error?: string
  onConfirm: () => void
}

export default function ConfirmDialog({ triggerLabel, title, message, confirmLabel, cancelLabel, isPending, error, onConfirm }: Props) {
  return (
    <DialogTrigger>
      <Button variant="danger" size="sm">{triggerLabel}</Button>
      <ModalOverlay className={styles.overlay} isDismissable>
        <Modal className={styles.modal}>
          <Dialog role="alertdialog" className={styles.dialog}>
            {({ close }) => (
              <>
                <Heading slot="title" className={styles.title}>{title}</Heading>
                <p>{message}</p>
                {error && <p role="alert" className={styles.error}>{error}</p>}
                <div className={styles.actions}>
                  <Button variant="outline" size="sm" onPress={close}>{cancelLabel}</Button>
                  <Button variant="danger" size="sm" isPending={isPending} onPress={onConfirm}>{confirmLabel}</Button>
                </div>
              </>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  )
}
