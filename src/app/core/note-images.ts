/** Wire format accepted by the local note API. */
export interface NoteImageUpload {
  name: string;
  mime_type: string;
  data_base64: string;
}
