import Button from 'ui/Button';

const SourceWaitingState = ({ onReviewSource }) => (
  <div className="sync-review-empty-state mt-5" data-testid="openapi-sync-source-waiting">
    <h4>Waiting for approval</h4>
    <Button size="sm" className="mt-3" onClick={onReviewSource} data-testid="openapi-sync-source-waiting-review">
      Review spec source
    </Button>
  </div>
);

export default SourceWaitingState;
