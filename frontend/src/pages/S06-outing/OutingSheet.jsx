import BottomSheet from '../../components/BottomSheet.jsx';

export default function OutingSheet({ title, onClose, className, children }) {
  return (
    <div className={className}>
      <BottomSheet open title={title} onClose={onClose}>
        {children}
      </BottomSheet>
    </div>
  );
}
