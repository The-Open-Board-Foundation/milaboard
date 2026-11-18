import EmojiPicker from './EmojiPicker';

export default function CalloutIconPicker(props) {
  return <EmojiPicker {...props} ariaLabel="Choose a callout icon" storagePrefix="mila:callout-emoji" />;
}
