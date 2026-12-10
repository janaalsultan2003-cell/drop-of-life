import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

// Password field with show/hide toggle
export default function PasswordInput({ className = '', ...props }) {
  const [visible, setVisible] = useState(false);
  return (
    <span className="passWrap">
      <input {...props} type={visible ? 'text' : 'password'} className={className} />
      <button type="button" className="passEye" tabIndex={-1} aria-label={visible ? 'hide' : 'show'} onClick={() => setVisible((v) => !v)}>
        {visible ? <EyeOff size={17} /> : <Eye size={17} />}
      </button>
    </span>
  );
}
