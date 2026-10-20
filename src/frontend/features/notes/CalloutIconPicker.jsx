import EmojiPicker from './EmojiPicker.jsx';

export default function CalloutIconPicker(props) {
  return <EmojiPicker {...props} ariaLabel="Choose a callout icon" storagePrefix="mila:callout-emoji" />;
}
